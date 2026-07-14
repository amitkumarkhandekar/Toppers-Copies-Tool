import sqlite3
import sys
import re

db_path = "search_index.db"

def extract_file_id(url_or_id):
    # Extract the Google Drive file ID from a standard URL if a URL is provided
    match = re.search(r'/d/([a-zA-Z0-9_-]+)', url_or_id)
    if match:
        return match.group(1)
    # If no URL pattern found, assume the user provided the ID directly
    return url_or_id

def main():
    if len(sys.argv) != 3:
        print("Usage: py update_gdrive_links.py <document_id> <gdrive_url_or_id>")
        print("Example: py update_gdrive_links.py 1 https://drive.google.com/file/d/1FlXFSTCY0rQ4UN58sMCNUNUZmJVelkAQ/view")
        sys.exit(1)

    doc_id = sys.argv[1]
    gdrive_input = sys.argv[2]
    
    file_id = extract_file_id(gdrive_input)
    print(f"Extracted Google Drive File ID: {file_id}")

    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    
    try:
        # Check if doc exists
        cursor.execute("SELECT file_name FROM documents WHERE id = ?", (doc_id,))
        doc = cursor.fetchone()
        
        if not doc:
            print(f"Error: Document with ID {doc_id} not found.")
            sys.exit(1)
            
        print(f"Updating Document: {doc[0]}")
        cursor.execute("UPDATE documents SET gdrive_id = ? WHERE id = ?", (file_id, doc_id))
        conn.commit()
        print("Success! gdrive_id has been saved.")
        
    except Exception as e:
        print(f"Error updating database: {e}")
    finally:
        conn.close()

if __name__ == "__main__":
    main()
