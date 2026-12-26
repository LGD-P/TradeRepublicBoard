"""An ETF sale must not look like a loss anywhere in the generated workbook.

openpyxl does not compute formulas, so LibreOffice recalculates the file. The
test is skipped where it is not installed.
"""
import os
import shutil
import subprocess
import sys

import pytest
from openpyxl import load_workbook

ROOT = os.path.dirname(os.path.dirname(__file__))
CASE = os.path.join(ROOT, "fixtures", "cases", "etf_sell.csv")
SOFFICE = shutil.which("soffice") or next(
    (p for p in (r"C:\Program Files\LibreOffice\program\soffice.exe",
                 "/Applications/LibreOffice.app/Contents/MacOS/soffice") if os.path.exists(p)), None)

pytestmark = pytest.mark.skipif(SOFFICE is None, reason="LibreOffice is not installed")


def recalculated(tmp_path, prices):
    src = str(tmp_path / "book.xlsx")
    subprocess.run([sys.executable, os.path.join(ROOT, "tr_board.py"), "--fi", CASE, "--fo", src, "--en"],
                   check=True, capture_output=True, cwd=str(tmp_path))
    wb = load_workbook(src)
    for row in wb["Investments"].iter_rows(min_row=5, max_row=11):
        if row[1].value in prices:
            row[2].value = prices[row[1].value]
    wb.save(src)
    subprocess.run([SOFFICE, "-env:UserInstallation=" + (tmp_path / "lo").as_uri(), "--headless", "--calc",
                    "--convert-to", "xlsx", "--outdir", str(tmp_path / "out"), src],
                   check=True, capture_output=True, timeout=120)
    return load_workbook(str(tmp_path / "out" / "book.xlsx"), data_only=True)


def rows(ws, label, col=1):
    """Rows whose `col` cell shows `label`, as lists of values."""
    return [[c.value for c in r] for r in ws.iter_rows() if r[col - 1].value == label]


def test_a_sale_is_not_a_loss(tmp_path):
    # World: 10 bought at 100, 5 sold at 120, now 120 -> +200.
    # S&P: 1 bought at 500, sold at 550, now 560 -> +50, nothing left.
    wb = recalculated(tmp_path, {"IE00B4L5Y983": 120, "IE00B5BMR087": 560})
    world, sp = "iShares Core MSCI World USD (Acc)", "iShares Core S&P 500 USD (Acc)"
    pct = 250 / 1500                                # over the money put in

    dash = wb["Dashboard"]
    assert [dash[c].value for c in ("F5", "J5", "L5")] == pytest.approx([350, 600, 250])
    assert [dash[c].value for c in ("N5", "H9")] == pytest.approx([pct, pct])
    march = rows(dash, "Mar 2025", 2)[0]
    assert march[4:9] == pytest.approx([-550, 350, 600, 250, pct])   # month, cumulative, value, gain, %
    assert rows(dash, "TOTAL", 2)[0][4:9] == pytest.approx([350, 350, 600, 250, pct])

    etf = wb["By ETF"]
    assert rows(etf, world)[0][4:9] == pytest.approx([400, 120, 600, 200, 0.2])
    assert rows(etf, sp)[0][4:9] == pytest.approx([-50, 560, 0, 50, 0.1])
    total, year_total, month_total = rows(etf, "TOTAL")
    assert [total[4], total[7], total[8]] == pytest.approx([350, 250, pct])
    # Selected year = 2025: only the sales, against today's price (560 vs 550).
    assert [year_total[2], year_total[4]] == pytest.approx([-1150, -10])
    assert [month_total[3], month_total[5]] == pytest.approx([-1150, -10])

    year = wb["Yearly"]
    assert rows(year, 2024)[0][4:8] == pytest.approx([1500, 1760, 260, 260 / 1500])
    assert rows(year, 2025)[0][4:7] == pytest.approx([-1150, -1160, -10])
    assert rows(year, "TOTAL")[0][4:8] == pytest.approx([350, 600, 250, pct])


def test_gains_stay_blank_until_prices_are_typed(tmp_path):
    wb = recalculated(tmp_path, {})
    blank = (None, "")
    assert wb["Dashboard"]["L5"].value in blank and wb["Dashboard"]["N5"].value in blank
    assert rows(wb["Yearly"], 2024)[0][6] in blank
    assert rows(wb["By ETF"], "iShares Core S&P 500 USD (Acc)")[0][7] in blank
