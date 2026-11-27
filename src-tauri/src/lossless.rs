use image::{ImageDecoder, ImageFormat, ImageReader};
use std::io::Cursor;

// Lossless WebP is 8-bit. Refuse conversions that would silently drop precision,
// resize a page, or discard animation. All source files stay untouched.
pub fn encode(input: &[u8]) -> Result<Vec<u8>, String> {
    let format = image::guess_format(input).map_err(|e| e.to_string())?;
    match format {
        ImageFormat::Png => {
            let decoder = image::codecs::png::PngDecoder::new(Cursor::new(input))
                .map_err(|e| e.to_string())?;
            if decoder.is_apng().map_err(|e| e.to_string())? {
                return Err("Animated PNG cannot be converted as a still page.".into());
            }
        }
        ImageFormat::WebP => {
            let decoder = image::codecs::webp::WebPDecoder::new(Cursor::new(input))
                .map_err(|e| e.to_string())?;
            if decoder.has_animation() {
                return Err("Animated WebP cannot be converted as a still page.".into());
            }
        }
        ImageFormat::Jpeg | ImageFormat::Bmp => (),
        _ => {
            return Err("Use a still PNG, JPEG, WebP, or BMP page for lossless conversion.".into())
        }
    }
    let mut decoder = ImageReader::with_format(Cursor::new(input), format)
        .into_decoder()
        .map_err(|e| e.to_string())?;
    let (width, height) = decoder.dimensions();
    if width == 0 || height == 0 || width > 16383 || height > 16383 {
        return Err(
            "Page dimensions exceed WebP's 16383 pixel limit; the original was kept.".into(),
        );
    }
    if decoder.color_type().bits_per_pixel() / decoder.color_type().channel_count() as u16 > 8 {
        return Err("This page has more than 8 bits per channel; WebP would lose precision. The original was kept.".into());
    }
    let icc = decoder
        .icc_profile()
        .map_err(|e| e.to_string())?
        .unwrap_or_default();
    let exif = decoder
        .exif_metadata()
        .map_err(|e| e.to_string())?
        .unwrap_or_default();
    let pixels = image::DynamicImage::from_decoder(decoder)
        .map_err(|e| e.to_string())?
        .into_rgba8();
    let mut config = webp::WebPConfig::new().map_err(|_| "Could not initialize WebP encoder.")?;
    config.lossless = 1;
    config.near_lossless = 100;
    config.exact = 1;
    config.quality = 100.0;
    config.method = 6;
    config.thread_level = 1;
    let encoded = webp::Encoder::from_rgba(pixels.as_raw(), width, height)
        .encode_advanced(&config)
        .map_err(|e| format!("WebP encoding failed: {e:?}"))?;
    let output = with_metadata(
        &encoded,
        width,
        height,
        &icc,
        &exif,
        pixels.pixels().any(|p| p[3] != 255),
    );
    let decoded = image::load_from_memory_with_format(&output, ImageFormat::WebP)
        .map_err(|e| e.to_string())?
        .into_rgba8();
    if decoded != pixels {
        return Err("Lossless pixel verification failed; the original was kept.".into());
    }
    Ok(output)
}

fn chunk(output: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    output.extend_from_slice(kind);
    output.extend_from_slice(&(data.len() as u32).to_le_bytes());
    output.extend_from_slice(data);
    if data.len() % 2 == 1 {
        output.push(0);
    }
}

fn with_metadata(
    webp: &[u8],
    width: u32,
    height: u32,
    icc: &[u8],
    exif: &[u8],
    alpha: bool,
) -> Vec<u8> {
    if icc.is_empty() && exif.is_empty() {
        return webp.to_vec();
    }
    let mut output = b"RIFF\0\0\0\0WEBP".to_vec();
    let mut header = vec![
        (if !icc.is_empty() { 0x20 } else { 0 })
            | (if !exif.is_empty() { 8 } else { 0 })
            | (if alpha { 0x10 } else { 0 }),
        0,
        0,
        0,
    ];
    header.extend_from_slice(&(width - 1).to_le_bytes()[..3]);
    header.extend_from_slice(&(height - 1).to_le_bytes()[..3]);
    chunk(&mut output, b"VP8X", &header);
    if !icc.is_empty() {
        chunk(&mut output, b"ICCP", icc);
    }
    // libwebp's still-image encoder produces a VP8L chunk without a VP8X header.
    output.extend_from_slice(&webp[12..]);
    if !exif.is_empty() {
        chunk(&mut output, b"EXIF", exif);
    }
    let size = (output.len() - 8) as u32;
    output[4..8].copy_from_slice(&size.to_le_bytes());
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{DynamicImage, ImageBuffer, Rgba};

    #[test]
    fn exact_rgba_including_invisible_colors_and_metadata() {
        let pixels = ImageBuffer::from_fn(16, 16, |x, y| {
            Rgba([
                x as u8 * 11,
                y as u8 * 13,
                173,
                if x == 0 { 0 } else { 255 },
            ])
        });
        let mut png = Cursor::new(Vec::new());
        DynamicImage::ImageRgba8(pixels.clone())
            .write_to(&mut png, ImageFormat::Png)
            .unwrap();
        let output = encode(png.get_ref()).unwrap();
        assert!(output.windows(4).any(|w| w == b"VP8L"));
        assert_eq!(
            image::load_from_memory(&output).unwrap().into_rgba8(),
            pixels
        );
        let tagged = with_metadata(&output, 16, 16, b"test-profile", b"test-exif", true);
        let mut decoder = ImageReader::new(Cursor::new(tagged))
            .with_guessed_format()
            .unwrap()
            .into_decoder()
            .unwrap();
        assert_eq!(decoder.icc_profile().unwrap().unwrap(), b"test-profile");
        assert_eq!(decoder.exif_metadata().unwrap().unwrap(), b"test-exif");
        assert_eq!(
            DynamicImage::from_decoder(decoder).unwrap().into_rgba8(),
            pixels
        );
    }

    #[test]
    fn refuses_high_bit_depth_and_invalid_input() {
        let image =
            DynamicImage::ImageLuma16(ImageBuffer::from_pixel(2, 2, image::Luma([54321u16])));
        let mut png = Cursor::new(Vec::new());
        image.write_to(&mut png, ImageFormat::Png).unwrap();
        assert!(encode(png.get_ref()).unwrap_err().contains("precision"));
        assert!(encode(b"not an image").is_err());
    }

    #[test]
    fn refuses_oversized_pages_without_resizing() {
        let image =
            DynamicImage::ImageLuma8(ImageBuffer::from_pixel(16384, 1, image::Luma([255u8])));
        let mut png = Cursor::new(Vec::new());
        image.write_to(&mut png, ImageFormat::Png).unwrap();
        assert!(encode(png.get_ref()).unwrap_err().contains("16383"));
    }
}
