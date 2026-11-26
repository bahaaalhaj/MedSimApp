"""Result boundary validation; never repair or overwrite a historical snapshot."""
import math
import re


def valid_result(result):
    def text(value):
        return isinstance(value, str) and bool(value.strip())

    def finite(value):
        try:
            return type(value) in (int, float) and math.isfinite(value)
        except OverflowError:
            return False

    def valid_range(row):
        value = row.get('referenceRange', {})
        return (isinstance(value, dict) and all(finite(value[k]) for k in ('low', 'high') if k in value)
                and ('text' not in value or text(value['text'])))

    if not isinstance(result, dict):
        return False
    kind = result.get('kind')
    flags = {'low', 'normal', 'high', 'positive', 'negative', 'indeterminate', 'abnormal'}
    if kind != 'panel' and (not isinstance(result.get('abnormality'), str) or result['abnormality'] not in flags):
        return False
    if kind == 'panel':
        rows = result.get('components')
        if not isinstance(rows, list) or not rows:
            return False
        if 'summary' in result and not text(result['summary']):
            return False
        for row in rows:
            if not isinstance(row, dict) or not text(row.get('label')) or not text(row.get('analyteId')):
                return False
            if not isinstance(row.get('abnormality'), str) or row['abnormality'] not in flags:
                return False
            value = row.get('value')
            if not (finite(value) or (text(value) and not re.fullmatch(r'[\d.,+\-eE]+|[+-]?(?:nan|inf(?:inity)?)', value.strip(), re.I))):
                return False
            if not valid_range(row):
                return False
            if finite(value) and not text(row.get('unit')):
                return False
            if 'unit' in row and not text(row['unit']):
                return False
        return True
    if kind == 'numeric':
        return finite(result.get('value')) and text(result.get('unit')) and valid_range(result)
    if kind == 'score':
        return finite(result.get('score')) and text(result.get('scale')) and text(result.get('interpretation'))
    if kind in {'report', 'image'}:
        optional_fields = ('impression',) if kind == 'report' else ('assetId', 'caption', 'license')
        return text(result.get('report')) and all(text(result[field]) for field in optional_fields if field in result)
    return False
