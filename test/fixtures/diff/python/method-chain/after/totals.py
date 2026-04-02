def monthly_totals(frame):
    return (
        frame[frame["amount"] > 0]
        .dropna(subset=["customer"])
        .assign(month=frame["date"].dt.to_period("M"))
        .groupby(["customer", "month"], as_index=False)
        .agg(total=("amount", "sum"), average=("amount", "mean"), count=("amount", "size"))
        .sort_values("total", ascending=False)
    )
