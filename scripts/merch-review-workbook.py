"""Create the private review workbook entirely in memory, with no public copy."""
import io
import json
import sys
from datetime import date
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.utils import get_column_letter

book = Workbook()
book.remove(book.active)
tables = json.load(sys.stdin)
for title, widths, writable in [
    ('Verifiche', [7, 23, 45, 10, 18, 23, 28, 45, 36, 54], {9}),
    ('Omaggi', [16, 14, 24, 46, 23, 10, 19, 22, 24, 38], {9, 10}),
]:
    sheet = book.create_sheet(title)
    sheet.freeze_panes = 'D2'
    sheet.sheet_view.showGridLines = False
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.page_setup.orientation = 'landscape'
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.print_title_rows = '1:1'
    for n, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(n)].width = width
    for i, row in enumerate(tables[title], 1):
        sheet.row_dimensions[i].height = 42 if i == 1 else (64 if title == 'Verifiche' else 32)
        for j, value in enumerate(row, 1):
            if i > 1 and value not in ('', None):
                if title == 'Verifiche' and j in (5, 6):
                    value = float(value.replace(',', '.'))
                if title == 'Omaggi' and j == 2:
                    value = date.fromisoformat(value)
            cell = sheet.cell(i, j, value if value != '' else None)
            if isinstance(value, str) and value:
                cell.data_type = 's'  # literal text, including product titles beginning with '='
            cell.font = Font(name='Calibri', size=11, bold=i==1, color='FFFFFF' if i==1 else '202B3E')
            bg = ('915400' if j in writable else '243652') if i==1 else ('FFF1C6' if j in writable else ('F1F5FA' if i%2==0 else 'FFFFFF'))
            cell.fill = PatternFill('solid', fgColor=bg)
            cell.alignment = Alignment(vertical='center', wrap_text=True)
            if i>1 and title=='Omaggi' and j==2:
                cell.number_format = 'dd/mm/yyyy'
            if i>1 and j in ((5,6) if title=='Verifiche' else (7,)):
                cell.number_format = '#,##0.00##' if title=='Omaggi' else '#,##0.00'
    sheet.auto_filter.ref = sheet.dimensions
    if title=='Omaggi':
        validation=DataValidation(type='list',formula1='"Marketing,Board,Team Ops,Sponsor,Sponsorship,altro,Ticketing,Merchandising,Commerciale,Media,Corporate"',allow_blank=True)
        validation.showErrorMessage=True
        validation.error='Selezionare un reparto dalla lista.'
        sheet.add_data_validation(validation)
        validation.add(f'I2:I{sheet.max_row}')
output=io.BytesIO()
book.save(output)
output.seek(0)
check=load_workbook(output)
assert check.sheetnames==['Verifiche','Omaggi']
for sheet in check:
    assert sheet.max_row==len(tables[sheet.title]) and sheet.max_column==10
    assert not any(c.data_type=='f' for row in sheet for c in row)
    if sheet.title=='Verifiche': assert all(row[8].value is None for row in list(sheet.rows)[1:])
assert all(row[9].value is None for row in list(check['Omaggi'].rows)[1:])
sys.stdout.buffer.write(output.getvalue())
