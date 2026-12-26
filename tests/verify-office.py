import re
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from docx import Document
from openpyxl import load_workbook

folder = Path(__file__).resolve().parents[1] / "reports-examples"
files = sorted(folder.glob("*.docx")) + sorted(folder.glob("*.xlsx"))
assert len(files) == 28

for path in files:
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        assert all("vba" not in name.lower() for name in archive.namelist())
        for name in archive.namelist():
            if name.endswith((".xml", ".rels")):
                ET.fromstring(archive.read(name))
            if name.endswith(".png"):
                assert archive.read(name).startswith(b"\x89PNG\r\n\x1a\n")
    if path.suffix == ".docx":
        document = Document(path)
        assert any(re.search(r"[А-Яа-яЁё]",p.text) for p in document.paragraphs)
        assert all(t.rows for t in document.tables)
        if "description" in path.name or "regulation" in path.name:
            assert document.inline_shapes
        if "documents" in path.name:
            assert len(document.sections) == 2
            assert document.sections[0].page_width < document.sections[0].page_height
            assert document.sections[1].page_width > document.sections[1].page_height
            assert all(len(t.columns) == 8 for t in document.tables)
        print(path.name, "sections", len(document.sections),
              "tables", len(document.tables), "images", len(document.inline_shapes))
    else:
        workbook = load_workbook(path)
        assert workbook.sheetnames == ["Матрица", "Легенда"]
        sheet = workbook.active
        role_matrix = "roleMatrix" in path.name
        assert sheet.page_setup.orientation == ("portrait" if role_matrix else "landscape")
        assert str(sheet.page_setup.paperSize) == (sheet.PAPERSIZE_A4 if role_matrix else sheet.PAPERSIZE_A3)
        assert sheet["A3"].value in {"Процесс / Субъект", "Субъект / Процесс", "Деятельность / Оргединица"}
        assert sheet["B3"].alignment.textRotation == 90
        assert sheet.merged_cells.ranges
        assert sheet.print_title_rows == "$3:$3"
        assert sheet.print_area
        print(path.name, "rows", sheet.max_row, "columns", sheet.max_column)
