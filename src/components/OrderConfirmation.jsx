import { CheckCircle2 } from 'lucide-react'
import { brl } from '../data/menu.js'

export default function OrderConfirmation({ order, onHome }) {
  return (
    <section className="order-confirmation container">
      <CheckCircle2 size={54} aria-hidden="true" />
      <span className="checkout__eyebrow">PEDIDO RECEBIDO</span>
      <h1 className="script">Obrigado, {order.customerName}!</h1>
      <p>Guarde este código para acompanhar ou retirar seu pedido.</p>
      <strong className="order-confirmation__code">{order.code}</strong>
      <div className="checkout__card order-confirmation__summary">
        <h2>Resumo</h2>
        <ul>
          {order.items.map((item) => (
            <li key={item.id}>
              <span>{item.quantity} × {item.name}</span>
              <strong>{brl(item.unitPriceCents * item.quantity / 100)}</strong>
            </li>
          ))}
        </ul>
        <p><span>Recebimento</span><strong>{order.fulfillment === 'delivery' ? 'Entrega' : 'Retirada no local'}</strong></p>
        {order.address && (
          <p><span>Endereço</span><strong>{[order.address.street, order.address.number, order.address.complement, order.address.neighborhood, order.address.reference].filter(Boolean).join(', ')}</strong></p>
        )}
        <p><span>Pagamento</span><strong>{order.paymentMethodLabel} · pendente de confirmação</strong></p>
        <p><span>Total</span><strong>{brl(order.totalCents / 100)}</strong></p>
      </div>
      <button className="btn btn--yellow" onClick={onHome}>Voltar ao início</button>
    </section>
  )
}
