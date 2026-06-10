import sys
import os

# Add project root to sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import api

def test_pyq_dashboard():
    print("Testing get_pyq_dashboard...")
    # Call dashboard endpoint
    res = api.get_pyq_dashboard("GS 1")
    
    sections = res.get("sections", [])
    found_inferred = False
    inferred_names = []
    combined_pages_checked = False
    
    for sec in sections:
        for pt in sec.get("points", []):
            for year, questions in pt.get("questions_by_year", {}).items():
                for q in questions:
                    q_text = q["question"]
                    if "Inferred Question" in q_text:
                        found_inferred = True
                        inferred_names.append(q_text)
                    
                    # Check if page number combines multiple pages
                    if "," in q["page_number"]:
                        print(f"  Found combined page numbers: '{q['page_number']}' for question: '{q_text[:60]}...'")
                        combined_pages_checked = True

    print(f"  Found inferred questions in output: {found_inferred} {inferred_names if found_inferred else ''}")
    assert not found_inferred, "Inferred Question should not be present in the dashboard output!"
    print("  [OK] get_pyq_dashboard Inferred Question Check Passed")
    if combined_pages_checked:
        print("  [OK] get_pyq_dashboard Combined Pages Check Passed")
    else:
        print("  [WARNING] No combined page questions found in GS 1 (might not have multiple pages in GS 1 data).")

def test_topper_details():
    print("Testing get_topper_details...")
    # Call topper-details endpoint
    res = api.get_topper_details("Artika Shukla")
    
    found_inferred = False
    combined_pages_checked = False
    
    for doc in res:
        for m in doc.get("qa_mappings", []):
            q_text = m["question"]
            if "Inferred Question" in q_text:
                found_inferred = True
            if "," in m["page_number"]:
                print(f"  Found combined page numbers in topper details: '{m['page_number']}' for question: '{q_text[:60]}...'")
                combined_pages_checked = True

    assert not found_inferred, "Inferred Question should not be present in topper details output!"
    print("  [OK] get_topper_details Inferred Question Check Passed")

if __name__ == "__main__":
    try:
        test_pyq_dashboard()
        test_topper_details()
        print("\nALL ENDPOINT INTEGRATION TESTS PASSED!")
    except Exception as e:
        print(f"\nENDPOINT INTEGRATION TESTS FAILED: {e}")
        import traceback
        traceback.print_exc()
