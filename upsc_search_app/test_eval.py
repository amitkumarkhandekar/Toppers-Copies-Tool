import requests

try:
    res = requests.post(
        "http://localhost:8000/api/evaluate-answer",
        data={"question": "test", "paper": "GS1", "marks": "10"},
        files={"images": ("test.jpg", b"fake_image_data", "image/jpeg")}
    )
    print("STATUS:", res.status_code)
    print("BODY:", res.text)
except Exception as e:
    print("ERROR:", str(e))
