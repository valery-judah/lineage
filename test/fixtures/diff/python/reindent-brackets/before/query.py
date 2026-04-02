def build_query(table, filters, order_by=None, limit=None):
    clauses = [f"{column} = %s"
        for column in filters]
    sql = "SELECT * FROM {} WHERE {}".format(
            table,
            " AND ".join(clauses))
    if order_by:
        sql += " ORDER BY " + ", ".join(
            order_by)
    if limit is not None:
        sql += " LIMIT %d" % (
                limit)
    return sql, list(filters.values())
