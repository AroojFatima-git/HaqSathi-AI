import unittest

from scripts.csv_to_supabase import EXPECTED_COLUMNS, _read_schemes


class CsvToSupabaseTests(unittest.TestCase):
    def test_reads_pipe_csv_and_converts_supabase_array_and_numeric_fields(self):
        schemes = _read_schemes()

        self.assertEqual(len(schemes), 4)
        self.assertEqual(tuple(schemes[0]), EXPECTED_COLUMNS)
        self.assertEqual(schemes[0]["education_levels"], ["undergraduate"])
        self.assertEqual(
            schemes[0]["required_flags"],
            ["enrolled_in_participating_institution", "demonstrated_financial_need"],
        )
        self.assertEqual(schemes[1]["min_marks_pct"], 60.0)
        self.assertIsNone(schemes[0]["min_age"])


if __name__ == "__main__":
    unittest.main()
