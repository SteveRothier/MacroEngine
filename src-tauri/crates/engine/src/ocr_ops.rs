//! Screen OCR via Windows.Media.Ocr (WinRT).

#[derive(Debug, thiserror::Error)]
pub enum OcrError {
    #[error("{0}")]
    Message(String),
}

/// OCR text in screen rectangle `(x, y, w, h)`.
pub fn ocr_screen_region(x: i32, y: i32, w: u32, h: u32) -> Result<String, OcrError> {
    #[cfg(windows)]
    {
        win::ocr_screen_region(x, y, w, h)
    }
    #[cfg(not(windows))]
    {
        let _ = (x, y, w, h);
        Err(OcrError::Message("ocr: unsupported platform".into()))
    }
}

#[cfg(windows)]
mod win {
    use super::OcrError;
    use crate::screen_match::capture_screen_rgb;
    use windows::Graphics::Imaging::{BitmapDecoder, BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

    pub fn ocr_screen_region(x: i32, y: i32, w: u32, h: u32) -> Result<String, OcrError> {
        let w = w.max(1);
        let h = h.max(1);
        let img = capture_screen_rgb(x, y, w, h).ok_or_else(|| {
            OcrError::Message("ocr: screen capture failed".into())
        })?;
        let png = encode_png(img.width, img.height, &img.pixels)?;
        let bitmap = software_bitmap_from_png(&png)?;
        let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|e| {
            OcrError::Message(format!(
                "ocr: engine unavailable — Windows.Media.Ocr requires Windows 10+ ({e})"
            ))
        })?;
        let result = engine
            .RecognizeAsync(&bitmap)
            .map_err(|e| OcrError::Message(format!("ocr: RecognizeAsync: {e}")))?
            .get()
            .map_err(|e| OcrError::Message(format!("ocr: recognize: {e}")))?;
        let text = result
            .Text()
            .map_err(|e| OcrError::Message(format!("ocr: Text: {e}")))?;
        Ok(text.to_string().trim().to_string())
    }

    fn encode_png(width: u32, height: u32, rgb: &[u8]) -> Result<Vec<u8>, OcrError> {
        let mut out = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut out, width, height);
            enc.set_color(png::ColorType::Rgb);
            enc.set_depth(png::BitDepth::Eight);
            let mut writer = enc
                .write_header()
                .map_err(|e| OcrError::Message(format!("ocr png: {e}")))?;
            writer
                .write_image_data(rgb)
                .map_err(|e| OcrError::Message(format!("ocr png data: {e}")))?;
        }
        Ok(out)
    }

    fn software_bitmap_from_png(png: &[u8]) -> Result<SoftwareBitmap, OcrError> {
        let stream = InMemoryRandomAccessStream::new()
            .map_err(|e| OcrError::Message(format!("ocr: stream: {e}")))?;
        {
            let writer = DataWriter::CreateDataWriter(&stream)
                .map_err(|e| OcrError::Message(format!("ocr: DataWriter: {e}")))?;
            writer
                .WriteBytes(png)
                .map_err(|e| OcrError::Message(format!("ocr: WriteBytes: {e}")))?;
            writer
                .StoreAsync()
                .map_err(|e| OcrError::Message(format!("ocr: StoreAsync: {e}")))?
                .get()
                .map_err(|e| OcrError::Message(format!("ocr: store: {e}")))?;
            writer
                .DetachStream()
                .map_err(|e| OcrError::Message(format!("ocr: DetachStream: {e}")))?;
        }
        stream
            .Seek(0)
            .map_err(|e| OcrError::Message(format!("ocr: Seek: {e}")))?;
        let decoder = BitmapDecoder::CreateAsync(&stream)
            .map_err(|e| OcrError::Message(format!("ocr: BitmapDecoder: {e}")))?
            .get()
            .map_err(|e| OcrError::Message(format!("ocr: decoder: {e}")))?;
        let soft = decoder
            .GetSoftwareBitmapAsync()
            .map_err(|e| OcrError::Message(format!("ocr: GetSoftwareBitmapAsync: {e}")))?
            .get()
            .map_err(|e| OcrError::Message(format!("ocr: software bitmap: {e}")))?;
        SoftwareBitmap::Convert(&soft, BitmapPixelFormat::Bgra8)
            .map_err(|e| OcrError::Message(format!("ocr: Convert Bgra8: {e}")))
    }
}
