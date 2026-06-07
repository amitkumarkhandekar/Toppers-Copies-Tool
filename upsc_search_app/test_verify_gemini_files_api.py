import os
import sys
from pathlib import Path

# Add project root to sys.path
PROJECT_ROOT = Path(__file__).parent
sys.path.insert(0, str(PROJECT_ROOT))

import config
import ocr_engine

def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except AttributeError:
        pass
    print("Testing Gemini Files API OCR...")
    print(f"Loaded {len(config.GEMINI_API_KEYS)} API Keys from .env.")
    
    # Locate a sample PDF
    sample_pdf = Path(config.DATA_ROOT) / "GS 4 - Ethics" / "diksha-joshi_rank19 GS 4.pdf"
    if not sample_pdf.exists():
        # fallback to any pdf
        pdfs = list(Path(config.DATA_ROOT).rglob("*.pdf"))
        if pdfs:
            sample_pdf = pdfs[0]
        else:
            print("No PDF files found to test.")
            return

    print(f"Using sample PDF: {sample_pdf} ({os.path.getsize(sample_pdf)/1e6:.2f} MB)")
    
    # Setup rotator with keys
    rotator = ocr_engine._setup_rotator(config.GEMINI_API_KEYS)
    if not rotator.has_keys():
        print("Error: No API Keys loaded. Check your .env.")
        return

    # Print keys count
    print(f"Rotator keys count: {len(rotator.api_keys)}")
    
    def log_print(msg: str):
        print(f"[LOG] {msg}")

    print("Starting process_pdf with gemini engine...")
    try:
        results = ocr_engine.process_pdf(
            pdf_path=str(sample_pdf),
            engine="gemini",
            api_key=config.GEMINI_API_KEYS,
            log_callback=log_print
        )
        print("OCR successfully finished!")
        print(f"Extracted page count: {len(results)}")
        if results:
            print("First page preview:")
            page_num, text = results[0]
            print(f"Page {page_num}: {text[:500]}...")
    except Exception as e:
        print(f"Failed to process PDF: {e}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    main()
