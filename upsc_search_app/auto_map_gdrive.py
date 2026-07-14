import sqlite3
import csv
import sys
import os

def main():
    csv_file = "drive_files.csv"
    db_path = "search_index.db"
    
    if not os.path.exists(csv_file):
        print(f"Error: Could not find {csv_file} in the current directory.")
        print("Please make sure you have saved the output from Google Apps Script as 'drive_files.csv'.")
        sys.exit(1)
        
    if not os.path.exists(db_path):
        print(f"Error: Database {db_path} not found.")
        sys.exit(1)

    print("Connecting to database...")
    conn = sqlite3.connect(db_path)
    cursor = conn.cursor()
    
    updates = 0
    not_found = 0
    
    try:
        with open(csv_file, mode='r', encoding='utf-8') as f:
            reader = csv.reader(f)
            # Skip header if it exists
            header = next(reader, None)
            
            for row in reader:
                if len(row) < 2:
                    continue
                filename = row[0].strip()
                file_id = row[1].strip()
                
                # Check if this filename exists in DB
                cursor.execute("SELECT id FROM documents WHERE file_name = ?", (filename,))
                doc = cursor.fetchone()
                
                if doc:
                    doc_id = doc[0]
                    cursor.execute("UPDATE documents SET gdrive_id = ? WHERE id = ?", (file_id, doc_id))
                    updates += 1
                else:
                    # Sometimes the CSV has a trailing .pdf but the DB might not, or vice versa
                    # Let's try matching with/without .pdf if exact match fails
                    if filename.lower().endswith(".pdf"):
                        name_without_ext = filename[:-4]
                    else:
                        name_without_ext = filename
                        filename = filename + ".pdf"
                        
                    cursor.execute("SELECT id FROM documents WHERE file_name = ? OR file_name = ?", (filename, name_without_ext))
                    doc = cursor.fetchone()
                    if doc:
                        doc_id = doc[0]
                        cursor.execute("UPDATE documents SET gdrive_id = ? WHERE id = ?", (file_id, doc_id))
                        updates += 1
                    else:
                        print(f"Warning: Filename '{row[0]}' found in Google Drive, but not found in local database. Skipping.")
                        not_found += 1
                        
        conn.commit()
        print("\n--- Summary ---")
        print(f"Successfully mapped {updates} documents to their Google Drive IDs!")
        if not_found > 0:
            print(f"{not_found} files were in Google Drive but not in your local database.")
            
    except Exception as e:
        print(f"An error occurred: {e}")
        conn.rollback()
    finally:
        conn.close()

if __name__ == "__main__":
    main()
