
import json
from pathlib import Path
import pandas as pd

# Input / output paths
DATA_DIR = Path(__file__).resolve().parent.parent / "data"
INPUT_XLSX = DATA_DIR / "../data/SBA_Papers_Metadata.xlsx"
OUTPUT_JSON = DATA_DIR / "../data/metadata.json"
SHEET_NAME = 0  # first sheet

def normalize_value(value):
    """
    Convert Excel values into JSON-safe values while preserving content.
    - NaN/empty cells -> None
    - pandas timestamps -> ISO string
    - everything else stays as-is
    """
    if pd.isna(value):
        return None

    # pandas / python datetime-like values
    if hasattr(value, "isoformat"):
        try:
            return value.isoformat()
        except Exception:
            pass

    return value

def main():
    df = pd.read_excel(INPUT_XLSX, sheet_name=SHEET_NAME, dtype=object)

    # Preserve the original column names exactly as they appear in Excel.
    columns = list(df.columns)

    records = []
    for _, row in df.iterrows():
        record = {}
        for col in columns:
            record[col] = normalize_value(row[col])
        records.append(record)

    with OUTPUT_JSON.open("w", encoding="utf-8") as f:
        json.dump(records, f, ensure_ascii=False, indent=2)

    print(f"Created {OUTPUT_JSON} with {len(records)} records and {len(columns)} columns.")
    print("Columns preserved exactly as in the Excel file:")
    for col in columns:
        print(f"- {repr(col)}")

if __name__ == "__main__":
    main()
