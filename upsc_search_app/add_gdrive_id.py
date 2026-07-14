import sqlite3
import os
import sys

db_path = "search_index.db"

if not os.path.exists(db_path):
    print(f"Error: {db_path} not found.")
    sys.exit(1)

conn = sqlite3.connect(db_path)
cursor = conn.cursor()

try:
    # Check if column already exists
    cursor.execute("PRAGMA table_info(documents)")
    columns = [info[1] for info in cursor.fetchall()]
    
    if "gdrive_id" not in columns:
        print("Adding gdrive_id column to documents table...")
        cursor.execute("ALTER TABLE documents ADD COLUMN gdrive_id TEXT")
        conn.commit()
        print("Successfully added gdrive_id column.")
    else:
        print("gdrive_id column already exists.")
        
except Exception as e:
    print(f"Error updating database: {e}")
finally:
    conn.close()
