# Manga Uploader

Prepare comic chapters on your Mac, convert pages to lossless WebP, review page order and spreads, and upload to storage you control.

## Get started

1. Download the universal DMG from [Releases](../../releases/latest) and drag Manga Uploader into Applications. The app is ad-hoc signed and is not Apple-notarized.
2. Open **Connect your storage** in the app. If you already have a setup file, choose **Import setup**. Otherwise select **Cloudflare R2**, **Amazon S3**, or **Other S3-compatible storage**. The app fills in the service URL for the first two.
3. Enter the bucket and its access keys, then click **Test connection**. Use credentials limited to the manga bucket with List, Read, Write, and Delete access. The app remembers the setup for you.
4. Use **Export setup** to move the setup to another computer. The export includes your secret key in plain text, so store it like a password. The blank [example](storage-setup.example.json) is optional.

You can preview and upload with just the private S3 connection. Add your own **Public reader URL** when you want to publish the reader. **Publish to website** uploads a reader script and copies the Shopify section for your site. Other sites can use an HTML mount with the uploaded reader script. Chapter images intended for the website need to be reachable through your public URL.

Custom storage must expose a path-style, HTTPS S3 endpoint with Signature Version 4 and the ListObjectsV2 and CopyObject operations. Supply the endpoint and your provider’s signing region. The app sends signed storage requests only to the configured endpoint and refuses redirects.

## Build on macOS

Install the Xcode Command Line Tools, Rust, and Tauri CLI 2.12.4. From the root of this repository run:

```sh
cargo tauri build --bundles app,dmg -- --locked
```

GitHub Actions builds a universal Apple silicon and Intel DMG. Run **Build macOS** manually for a build artifact, or push a tag matching the version in `src-tauri/tauri.conf.json` to publish the DMG and SHA-256 checksum to Releases. The workflow needs no storage keys or service secrets.
