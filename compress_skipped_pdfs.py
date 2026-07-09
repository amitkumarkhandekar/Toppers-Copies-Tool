# PDF Compressor for Skipped Copies (v2 - Fixed)
# =================================================
# Reads 'Skipped Copies.txt' to find PDFs that were skipped (>50 MB).
# Compresses them by re-rendering each page as a JPEG image at reduced
# quality/resolution, then rebuilding the PDF.
#
# v2 Fix: Close source PDF BEFORE replacing the file to avoid
# [WinError 5] Access is denied errors.
#
# Usage:
#   py compress_skipped_pdfs.py

import os
import re
import sys
import time
import shutil
import fitz  # PyMuPDF
from PIL import Image
import io


# --- Configuration -----------------------------------------------------------
SKIPPED_FILE = r"D:\UPSC 2026\Toppers Copies\Topper Copies\Skipped Copies.txt"
TARGET_SIZE_MB = 40          # Target output size in MB
MAX_RETRIES = 3              # Max compression attempts per PDF
BACKUP_SUFFIX = ".backup"    # Suffix for backup files
# -----------------------------------------------------------------------------


def parse_skipped_file(filepath):
    # Parse the Skipped Copies.txt and extract unique PDF file paths.
    pattern = re.compile(r'^\[[\d.]+ MB\]\s+(.+\.pdf)\s*$', re.IGNORECASE)
    pdf_paths = set()

    with open(filepath, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            match = pattern.match(line)
            if match:
                path = match.group(1).strip()
                if os.path.isfile(path):
                    pdf_paths.add(path)

    return sorted(pdf_paths)


def get_file_size_mb(filepath):
    return os.path.getsize(filepath) / (1024 * 1024)


def estimate_params(original_size_mb, target_size_mb):
    # Estimate DPI and JPEG quality to hit the target size.
    ratio = target_size_mb / original_size_mb

    # Clamp ratio
    ratio = max(0.1, min(ratio, 0.9))

    if ratio >= 0.7:
        dpi = 200
        quality = 75
    elif ratio >= 0.5:
        dpi = 175
        quality = 65
    elif ratio >= 0.35:
        dpi = 150
        quality = 55
    elif ratio >= 0.25:
        dpi = 140
        quality = 45
    else:
        dpi = 120
        quality = 40

    return dpi, quality


def compress_pdf(input_path, target_size_mb=TARGET_SIZE_MB):
    # Compress a PDF by rendering each page as a JPEG image and rebuilding.
    # Returns (success, new_size_mb, message).
    original_size_mb = get_file_size_mb(input_path)
    filename = os.path.basename(input_path)

    if original_size_mb <= target_size_mb:
        return True, original_size_mb, "Already under %d MB" % target_size_mb

    print("\n" + "=" * 70)
    print("  Compressing: %s" % filename)
    print("  Original:    %.1f MB -> Target: <=%d MB" % (original_size_mb, target_size_mb))
    print("=" * 70)

    # Calculate initial params
    dpi, quality = estimate_params(original_size_mb, target_size_mb)

    for attempt in range(1, MAX_RETRIES + 1):
        print("\n  Attempt %d/%d: DPI=%d, Quality=%d" % (attempt, MAX_RETRIES, dpi, quality))

        try:
            # Open source PDF
            src_doc = fitz.open(input_path)
            page_count = len(src_doc)
            if attempt == 1:
                print("  Pages: %d" % page_count)

            # Create new PDF
            new_doc = fitz.open()
            zoom = dpi / 72.0
            mat = fitz.Matrix(zoom, zoom)

            start_time = time.time()

            for page_num in range(page_count):
                page = src_doc[page_num]

                # Render page to pixmap (image)
                pix = page.get_pixmap(matrix=mat, alpha=False)

                # Convert to PIL Image for JPEG compression
                img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)

                # Compress as JPEG
                img_buffer = io.BytesIO()
                img.save(img_buffer, format="JPEG", quality=quality, optimize=True)
                img_buffer.seek(0)

                # Create new page with same dimensions as original
                orig_rect = page.rect
                new_page = new_doc.new_page(
                    width=orig_rect.width,
                    height=orig_rect.height
                )

                # Insert the compressed image to fill the page
                new_page.insert_image(
                    new_page.rect,
                    stream=img_buffer.getvalue()
                )

                # Progress indicator
                if (page_num + 1) % 5 == 0 or page_num == page_count - 1:
                    elapsed = time.time() - start_time
                    pct = (page_num + 1) / page_count * 100
                    sys.stdout.write("\r    Page %d/%d (%.0f%%) - %.1fs" % (page_num + 1, page_count, pct, elapsed))
                    sys.stdout.flush()

            print()  # newline after progress

            # CRITICAL: Close the source document BEFORE saving/replacing
            src_doc.close()
            src_doc = None

            # Save to temporary file
            temp_path = input_path + ".compressed_temp"
            new_doc.save(temp_path, deflate=True, garbage=4)
            new_doc.close()

            new_size_mb = get_file_size_mb(temp_path)
            reduction = (1 - new_size_mb / original_size_mb) * 100

            print("  Result: %.1f MB (%.1f%% reduction)" % (new_size_mb, reduction))

            if new_size_mb <= target_size_mb:
                # Success! Replace original with compressed version
                backup_path = input_path + BACKUP_SUFFIX

                # Create backup (remove old backup if exists)
                if os.path.exists(backup_path):
                    os.remove(backup_path)
                shutil.copy2(input_path, backup_path)

                # Replace original - source doc is already closed
                os.replace(temp_path, input_path)

                print("  [OK] SUCCESS: %.1f MB -> %.1f MB" % (original_size_mb, new_size_mb))
                print("  [OK] Backup saved: %s" % os.path.basename(backup_path))

                return True, new_size_mb, "Compressed successfully"
            else:
                # Need more aggressive compression - clean up temp
                os.remove(temp_path)

                # Reduce quality and DPI for next attempt
                over_ratio = new_size_mb / target_size_mb
                quality = max(25, int(quality / over_ratio * 0.85))
                dpi = max(100, int(dpi / (over_ratio ** 0.3)))

                print("  [!!] Still over target. Retrying with DPI=%d, Quality=%d" % (dpi, quality))

        except Exception as e:
            print("  [FAIL] Error on attempt %d: %s" % (attempt, e))
            # Clean up
            if 'src_doc' in dir() and src_doc is not None:
                try:
                    src_doc.close()
                except:
                    pass
            temp_path = input_path + ".compressed_temp"
            if os.path.exists(temp_path):
                try:
                    os.remove(temp_path)
                except:
                    pass

            if attempt == MAX_RETRIES:
                return False, original_size_mb, "Failed after %d attempts: %s" % (MAX_RETRIES, e)

    return False, original_size_mb, "Could not reach target after %d attempts" % MAX_RETRIES


def cleanup_temp_files(pdf_paths):
    # Clean up any leftover .compressed_temp files from previous failed runs
    cleaned = 0
    for path in pdf_paths:
        temp_path = path + ".compressed_temp"
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
                cleaned += 1
            except:
                pass
    if cleaned > 0:
        print("  Cleaned up %d leftover temp files." % cleaned)


def main():
    print("=" * 70)
    print("  PDF Compressor for Skipped Copies (v2)")
    print("  Target: Reduce PDFs >50 MB to <=40 MB")
    print("=" * 70)

    # Parse the skipped copies file
    if not os.path.isfile(SKIPPED_FILE):
        print("\n[FAIL] Skipped copies file not found: %s" % SKIPPED_FILE)
        sys.exit(1)

    pdf_paths = parse_skipped_file(SKIPPED_FILE)

    if not pdf_paths:
        print("\n[FAIL] No PDF files found in skipped copies file.")
        sys.exit(1)

    # Clean up temp files from previous runs
    cleanup_temp_files(pdf_paths)

    # Show summary
    print("\nFound %d unique PDFs to compress:\n" % len(pdf_paths))
    total_original = 0
    for i, path in enumerate(pdf_paths, 1):
        size_mb = get_file_size_mb(path)
        total_original += size_mb
        print("  %2d. [%6.1f MB] %s" % (i, size_mb, os.path.basename(path)))

    print("\n  Total original size: %.1f MB" % total_original)
    print("  Target total size:   <=%d MB" % (TARGET_SIZE_MB * len(pdf_paths)))
    print()

    # Confirm before proceeding
    response = input("Proceed with compression? (y/n): ").strip().lower()
    if response != 'y':
        print("Aborted.")
        sys.exit(0)

    # Process each PDF
    results = []
    total_start = time.time()

    for i, path in enumerate(pdf_paths, 1):
        print("\n[%d/%d] Processing..." % (i, len(pdf_paths)))
        success, new_size, message = compress_pdf(path)
        results.append((path, success, new_size, message))

    total_elapsed = time.time() - total_start

    # Final summary
    print("\n" + "=" * 70)
    print("  COMPRESSION SUMMARY")
    print("=" * 70)

    success_count = 0
    fail_count = 0
    total_new = 0

    for path, success, new_size, message in results:
        filename = os.path.basename(path)
        status = "[OK]" if success else "[FAIL]"
        print("  %s [%6.1f MB] %s -- %s" % (status, new_size, filename, message))
        total_new += new_size
        if success:
            success_count += 1
        else:
            fail_count += 1

    saved = total_original - total_new
    print("\n  Successful: %d/%d" % (success_count, len(results)))
    print("  Failed:     %d/%d" % (fail_count, len(results)))
    print("  Original:   %.1f MB" % total_original)
    print("  New:        %.1f MB" % total_new)
    if total_original > 0:
        print("  Saved:      %.1f MB (%.1f%%)" % (saved, saved / total_original * 100))
    print("  Time:       %ds (%.1f min)" % (total_elapsed, total_elapsed / 60))
    print("=" * 70)


if __name__ == "__main__":
    main()
