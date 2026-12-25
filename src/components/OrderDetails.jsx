import { brl } from '../data/menu.js'

const statusLabels = {
  none: 'Criado',
  pending: 'Pendente',
  preparing: 'Em preparação',
  ready: 'Pronto',
  out_for_delivery: 'Saiu para entrega',
  completed: 'Concluído',
  cancelled: 'Cancelado',
}

export default function OrderDetails({ order, children }) {
  const fullAddress = order.address
    ? [order.address.street, order.address.number, order.address.complement, order.address.neighborhood, order.address.reference && `Referência: ${order.address.reference}`]
      .filter(Boolean).join(' · ')
    : ''

  return (
    <article className="staff-order">
      <header className="staff-order__header">
        <div>
          <span className="staff-order__label">CÓDIGO DO PEDIDO</span>
          <strong className="staff-order__code">{order.code}</strong>
        </div>
        <div className="staff-order__badges">
          <span className={`status-badge status-badge--${order.paymentStatus}`}>{order.paymentStatus === 'paid' ? 'PAGO' : 'PENDENTE'}</span>
          <span className={`status-badge status-badge--${order.status}`}>{order.statusLabel}</span>
        </div>
      </header>

      <div className="staff-order__customer">
        <strong>{order.customerName}</strong>
        <a href={`tel:${order.customerPhone.replace(/[^\d+]/g, '')}`}>{order.customerPhone}</a>
      </div>

      <dl className="staff-order__facts">
        <div><dt>Recebimento</dt><dd>{order.fulfillment === 'delivery' ? 'Entrega' : 'Retirada no local'}</dd></div>
        <div><dt>Pagamento</dt><dd>{order.paymentMethodLabel}</dd></div>
        <div><dt>Recebido</dt><dd>{order.paymentStatus === 'paid' ? `${order.paidBy || 'Equipe'} · ${new Date(order.paidAt).toLocaleString('pt-BR')}` : 'Aguardando confirmação'}</dd></div>
        <div><dt>Pedido feito</dt><dd>{new Date(order.createdAt).toLocaleString('pt-BR')}</dd></div>
        {order.courierUsername && <div><dt>Entregador</dt><dd>{order.courierUsername}</dd></div>}
      </dl>

      {fullAddress && <p className="staff-order__address"><strong>Endereço:</strong> {fullAddress}</p>}
      <ul className="staff-order__items">
        {order.items.map((item) => (
          <li key={item.id}>
            <span>{item.quantity} × {item.name}</span>
            <strong>{brl(item.unitPriceCents * item.quantity / 100)}</strong>
          </li>
        ))}
      </ul>
      <p className="staff-order__total"><span>Total</span><strong>{brl(order.totalCents / 100)}</strong></p>

      {order.history.length > 0 && (
        <details className="staff-order__history">
          <summary>Histórico de andamento</summary>
          <ul>
            {order.history.map((event) => (
              <li key={`${event.to_status}-${event.created_at}`}>
                {statusLabels[event.from_status] || event.from_status} → {statusLabels[event.to_status] || event.to_status} · {event.changed_by || 'Site'} · {new Date(event.created_at).toLocaleString('pt-BR')}
              </li>
            ))}
          </ul>
        </details>
      )}
      {children}
    </article>
  )
}
