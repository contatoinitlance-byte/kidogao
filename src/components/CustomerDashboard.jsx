import { useCallback, useEffect, useState } from 'react'
import { CircleUserRound, Clock3, LogOut, RefreshCw, ShoppingBag } from 'lucide-react'
import { api } from '../api.js'
import { brl } from '../data/menu.js'

const deliverySteps = [
  ['pending', 'Pedido recebido'],
  ['preparing', 'Em preparo'],
  ['ready', 'Pronto'],
  ['out_for_delivery', 'Saiu para entrega'],
  ['completed', 'Entregue'],
]
const pickupSteps = [
  ['pending', 'Pedido recebido'],
  ['preparing', 'Em preparo'],
  ['ready', 'Pronto para retirada'],
  ['completed', 'Retirado'],
]

function OrderProgress({ order }) {
  const steps = order.fulfillment === 'delivery' ? deliverySteps : pickupSteps
  const current = steps.findIndex(([status]) => status === order.status)

  if (order.status === 'cancelled') {
    return <p className="customer-order__cancelled">Este pedido foi cancelado.</p>
  }

  return (
    <ol className="customer-progress" aria-label="Andamento do pedido">
      {steps.map(([status, label], index) => (
        <li
          key={status}
          className={`${index < current ? 'is-done' : ''}${index === current ? ' is-current' : ''}`}
          aria-current={index === current ? 'step' : undefined}
        >
          <span className="customer-progress__dot" />
          <span>{label}</span>
        </li>
      ))}
    </ol>
  )
}

export default function CustomerDashboard({ user, onLogout, onMenu }) {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const result = await api('/api/customer/orders')
      setOrders(result.orders)
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    const timer = window.setInterval(refresh, 10000)
    return () => window.clearInterval(timer)
  }, [refresh])

  return (
    <main className="customer-account container">
      <header className="customer-account__header">
        <div>
          <span className="checkout__eyebrow">MINHA CONTA</span>
          <h1 className="script">Olá, {user.name}</h1>
        </div>
        <div className="customer-account__actions">
          <button className="btn btn--soft" onClick={onMenu}><ShoppingBag size={18} /> Ver cardápio</button>
          <button className="customer-account__logout" onClick={onLogout}><LogOut size={18} /> Sair</button>
        </div>
      </header>

      <section className="customer-profile" aria-label="Perfil do cliente">
        <CircleUserRound size={30} />
        <div><strong>{user.name}</strong><span>{user.email}</span></div>
      </section>

      <section className="customer-orders">
        <header className="customer-orders__heading">
          <div><span className="checkout__eyebrow">ACOMPANHAMENTO</span><h2 className="script">Seus pedidos</h2></div>
          <button className="customer-account__refresh" onClick={refresh} aria-label="Atualizar pedidos"><RefreshCw size={18} /> Atualizar</button>
        </header>
        {error && <p className="staff-error" role="alert">{error}</p>}
        {loading && <p className="staff-muted">Carregando pedidos…</p>}
        {!loading && !error && orders.length === 0 && (
          <div className="customer-orders__empty">
            <Clock3 size={28} />
            <p>Você ainda não fez pedidos.</p>
            <button className="btn btn--yellow" onClick={onMenu}>Explorar cardápio</button>
          </div>
        )}
        {orders.map((order) => (
          <article className="customer-order" key={order.id}>
            <header className="customer-order__header">
              <div><span>CÓDIGO DO PEDIDO</span><strong>{order.code}</strong></div>
              <div className="customer-order__badges">
                <span className={`status-badge status-badge--${order.status}`}>{order.statusLabel}</span>
                <span className={`status-badge status-badge--${order.paymentStatus}`}>{order.paymentStatus === 'paid' ? 'PAGO' : 'PAGAMENTO PENDENTE'}</span>
              </div>
            </header>
            <p className="customer-order__date">{new Date(order.createdAt).toLocaleString('pt-BR')} · {brl(order.totalCents / 100)}</p>
            <OrderProgress order={order} />
            <details className="customer-order__details">
              <summary>Ver itens e detalhes</summary>
              <ul>{order.items.map((item) => <li key={item.id}>{item.quantity} × {item.name}</li>)}</ul>
              <p>{order.fulfillment === 'delivery' ? 'Entrega' : 'Retirada no local'} · {order.paymentMethodLabel}</p>
              {order.address && <p>{[order.address.street, order.address.number, order.address.complement, order.address.neighborhood].filter(Boolean).join(', ')}</p>}
            </details>
          </article>
        ))}
      </section>
    </main>
  )
}
