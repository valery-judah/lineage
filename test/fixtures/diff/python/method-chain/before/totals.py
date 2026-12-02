def monthly_totals(frame):
    return (
        frame[frame["amount"] > 0]
        .assign(month=frame["date"].dt.to_period("M"))
        .groupby(["customer", "month"])
        .agg(total=("amount", "sum"), count=("amount", "size"))
        .reset_index()
    )
