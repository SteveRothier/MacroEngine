//! Screen region capture + PNG template matching for `screen.image` / pixel regions.

use std::fs::File;
use std::io::BufReader;
use std::path::Path;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum ScreenMatchError {
    #[error("{0}")]
    Message(String),
}

/// RGB buffer (row-major, 3 bytes/pixel).
#[derive(Debug, Clone)]
pub struct RgbImage {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<u8>,
}

impl RgbImage {
    pub fn get(&self, x: u32, y: u32) -> Option<(u8, u8, u8)> {
        if x >= self.width || y >= self.height {
            return None;
        }
        let i = ((y * self.width + x) * 3) as usize;
        Some((self.pixels[i], self.pixels[i + 1], self.pixels[i + 2]))
    }
}

/// Load a PNG file as RGB (alpha discarded / composited on black).
pub fn load_png_rgb(path: &Path) -> Result<RgbImage, ScreenMatchError> {
    let file = File::open(path).map_err(|e| {
        ScreenMatchError::Message(format!("screen.image: ouverture {}: {e}", path.display()))
    })?;
    let decoder = png::Decoder::new(BufReader::new(file));
    let mut reader = decoder.read_info().map_err(|e| {
        ScreenMatchError::Message(format!("screen.image: png {}: {e}", path.display()))
    })?;
    let mut buf = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).map_err(|e| {
        ScreenMatchError::Message(format!("screen.image: frame {}: {e}", path.display()))
    })?;
    let width = info.width;
    let height = info.height;
    let rgb = match info.color_type {
        png::ColorType::Rgb => buf[..info.buffer_size()].to_vec(),
        png::ColorType::Rgba => {
            let src = &buf[..info.buffer_size()];
            let mut out = Vec::with_capacity((width * height * 3) as usize);
            for chunk in src.chunks_exact(4) {
                out.extend_from_slice(&chunk[..3]);
            }
            out
        }
        png::ColorType::Grayscale => {
            let src = &buf[..info.buffer_size()];
            let mut out = Vec::with_capacity((width * height * 3) as usize);
            for &g in src {
                out.extend_from_slice(&[g, g, g]);
            }
            out
        }
        png::ColorType::GrayscaleAlpha => {
            let src = &buf[..info.buffer_size()];
            let mut out = Vec::with_capacity((width * height * 3) as usize);
            for chunk in src.chunks_exact(2) {
                let g = chunk[0];
                out.extend_from_slice(&[g, g, g]);
            }
            out
        }
        other => {
            return Err(ScreenMatchError::Message(format!(
                "screen.image: color type non supporté ({other:?})"
            )));
        }
    };
    Ok(RgbImage {
        width,
        height,
        pixels: rgb,
    })
}

/// Similarity 0.0–100.0 between two equal-sized RGB images (mean channel match).
pub fn similarity_pct(a: &RgbImage, b: &RgbImage) -> f64 {
    if a.width != b.width || a.height != b.height || a.pixels.is_empty() {
        return 0.0;
    }
    let n = a.pixels.len();
    let mut sum_diff = 0u64;
    for i in 0..n {
        sum_diff += u64::from(a.pixels[i].abs_diff(b.pixels[i]));
    }
    let mean = sum_diff as f64 / n as f64;
    ((1.0 - mean / 255.0) * 100.0).clamp(0.0, 100.0)
}

/// Capture screen RGB rectangle (Windows BitBlt). Returns None on failure / non-Windows.
pub fn capture_screen_rgb(x: i32, y: i32, w: u32, h: u32) -> Option<RgbImage> {
    crate::input::capture_screen_rgb(x, y, w, h)
}

/// Capture a square region centered on `(cx, cy)` and write a PNG template.
/// Returns the absolute path written.
pub fn capture_template_png_at(
    config_dir: &Path,
    cx: i32,
    cy: i32,
    size: u32,
) -> Result<String, ScreenMatchError> {
    let size = size.clamp(16, 256);
    let half = (size / 2) as i32;
    let x = cx.saturating_sub(half);
    let y = cy.saturating_sub(half);
    let img = capture_screen_rgb(x, y, size, size).ok_or_else(|| {
        ScreenMatchError::Message("template capture failed".into())
    })?;
    let dir = config_dir.join("templates");
    std::fs::create_dir_all(&dir).map_err(|e| {
        ScreenMatchError::Message(format!("templates dir: {e}"))
    })?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let path = dir.join(format!("tpl-{ts}.png"));
    let file = std::fs::File::create(&path).map_err(|e| {
        ScreenMatchError::Message(format!("template write: {e}"))
    })?;
    let mut enc = png::Encoder::new(file, img.width, img.height);
    enc.set_color(png::ColorType::Rgb);
    enc.set_depth(png::BitDepth::Eight);
    let mut writer = enc.write_header().map_err(|e| {
        ScreenMatchError::Message(format!("template png: {e}"))
    })?;
    writer.write_image_data(&img.pixels).map_err(|e| {
        ScreenMatchError::Message(format!("template png data: {e}"))
    })?;
    Ok(path.to_string_lossy().into_owned())
}

/// Capture a screen rectangle and return a base64 PNG. Does not write a file.
pub fn capture_screen_region_png(
    x: i32,
    y: i32,
    w: u32,
    h: u32,
) -> Result<String, ScreenMatchError> {
    let w = w.clamp(32, 640);
    let h = h.clamp(32, 480);
    let img = capture_screen_rgb(x, y, w, h).ok_or_else(|| {
        ScreenMatchError::Message("screen region capture failed".into())
    })?;
    let mut bytes = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut bytes, img.width, img.height);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().map_err(|e| {
            ScreenMatchError::Message(format!("region png: {e}"))
        })?;
        writer.write_image_data(&img.pixels).map_err(|e| {
            ScreenMatchError::Message(format!("region png data: {e}"))
        })?;
    }
    use base64::Engine;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Match template at screen (x,y). Returns similarity percent or error.
pub fn match_template_at(
    template_path: &Path,
    x: i32,
    y: i32,
) -> Result<f64, ScreenMatchError> {
    let template = load_png_rgb(template_path)?;
    if template.width == 0 || template.height == 0 {
        return Err(ScreenMatchError::Message(
            "screen.image: modèle vide".into(),
        ));
    }
    let screen = capture_screen_rgb(x, y, template.width, template.height).ok_or_else(|| {
        ScreenMatchError::Message("screen.image: capture écran impossible".into())
    })?;
    Ok(similarity_pct(&template, &screen))
}

/// True when similarity >= threshold (1–100).
pub fn template_matches(path: &Path, x: i32, y: i32, threshold: u8) -> Result<bool, ScreenMatchError> {
    let score = match_template_at(path, x, y)?;
    Ok(score >= f64::from(threshold.min(100)))
}

/// Search template inside screen rectangle. Returns top-left of best match ≥ threshold, if any.
/// Step skips pixels for speed (1 = exhaustive).
pub fn find_template_in_region(
    template_path: &Path,
    x1: i32,
    y1: i32,
    x2: i32,
    y2: i32,
    threshold: u8,
    step: u32,
) -> Result<Option<(i32, i32)>, ScreenMatchError> {
    let template = load_png_rgb(template_path)?;
    if template.width == 0 || template.height == 0 {
        return Err(ScreenMatchError::Message(
            "screen.image: modèle vide".into(),
        ));
    }
    let left = x1.min(x2);
    let top = y1.min(y2);
    let right = x1.max(x2);
    let bottom = y1.max(y2);
    let region_w = (right - left).max(0) as u32;
    let region_h = (bottom - top).max(0) as u32;
    if region_w < template.width || region_h < template.height {
        return Ok(None);
    }
    let screen = capture_screen_rgb(left, top, region_w, region_h).ok_or_else(|| {
        ScreenMatchError::Message("screen.image: capture écran impossible".into())
    })?;
    let step = step.max(1);
    let thr = f64::from(threshold.min(100));
    let mut best: Option<(f64, i32, i32)> = None;
    let max_x = screen.width.saturating_sub(template.width);
    let max_y = screen.height.saturating_sub(template.height);
    let mut y = 0u32;
    while y <= max_y {
        let mut x = 0u32;
        while x <= max_x {
            let score = patch_similarity(&screen, &template, x, y);
            if score >= thr {
                let abs_x = left + x as i32;
                let abs_y = top + y as i32;
                if best.map(|(s, _, _)| score > s).unwrap_or(true) {
                    best = Some((score, abs_x, abs_y));
                }
            }
            x = x.saturating_add(step);
        }
        y = y.saturating_add(step);
    }
    Ok(best.map(|(_, x, y)| (x, y)))
}

fn patch_similarity(screen: &RgbImage, template: &RgbImage, ox: u32, oy: u32) -> f64 {
    let tw = template.width;
    let th = template.height;
    if ox + tw > screen.width || oy + th > screen.height {
        return 0.0;
    }
    let n = (tw * th * 3) as usize;
    let mut sum_diff = 0u64;
    for ty in 0..th {
        for tx in 0..tw {
            let si = (((oy + ty) * screen.width + (ox + tx)) * 3) as usize;
            let ti = ((ty * tw + tx) * 3) as usize;
            sum_diff += u64::from(screen.pixels[si].abs_diff(template.pixels[ti]));
            sum_diff += u64::from(screen.pixels[si + 1].abs_diff(template.pixels[ti + 1]));
            sum_diff += u64::from(screen.pixels[si + 2].abs_diff(template.pixels[ti + 2]));
        }
    }
    let mean = sum_diff as f64 / n as f64;
    ((1.0 - mean / 255.0) * 100.0).clamp(0.0, 100.0)
}
