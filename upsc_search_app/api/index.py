import sys
import os

# Add the parent directory to the Python path so it can import api.py, config.py, etc.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# Import the FastAPI app instance from api.py
from api import app
