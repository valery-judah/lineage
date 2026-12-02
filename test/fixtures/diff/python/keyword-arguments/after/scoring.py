from reconciliation.results import MatchResult


def match_invoice(row, best_score, best_date_score):
    return MatchResult(
        invoice_date_is_matched=False,
        invoice_amount_score=None,
        invoice_amount_is_matched=False,
        invoice_total_score=None,
        transaction_amount_score=best_score,
        transaction_amount_is_matched=row.amount_is_matched,
        transaction_date_score=best_date_score,
        transaction_date_is_matched=row.date_is_matched,
        transaction_vendor_is_matched=row.vendor_is_matched,
        transaction_total_score=best_score,
    )


def match_statement(row, best_score):
    return MatchResult(
        statement_amount_score=best_score,
        statement_date_is_matched=row.date_is_matched,
        invoice_total_score=None,
        statement_total_score=best_score,
    )
