def notify(user, order):
    message = f"Hello {user.first_name}, your order {order.id} of {order.total:.2f} {order.currency} has shipped and should arrive on {order.eta:%d %B}."
    if user.wants_sms and user.phone_number and not user.unsubscribed and order.total >= 0:
        send_sms(user.phone_number, message)
    return message
