import { useCallback, useEffect, useState } from 'react'
import { LogOut, PackageCheck, RefreshCw } from 'lucide-react'
import { api } from '../api.js'
import OrderDetails from './OrderDetails.jsx'

export default function CourierDashboard({ user, onLogout }) {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    try {
      const result = await api('/api/courier/orders')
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

  const update = async (order, action, body) => {
    setBusy(order.id)
    setError('')
    setNotice('')
    try {
      await api(`/api/courier/orders/${encodeURIComponent(order.id)}/${action}`, { method: 'PATCH', body })
      await refresh()
      setNotice(`Pedido ${order.code} atualizado.`)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <main className="staff-app courier-app">
      <header className="courier-header">
        <div><span className="staff-header__icon"><PackageCheck size={22} /></span><div><span>ENTREGAS KIDOGÃO</span><strong>{user.username}</strong></div></div>
        <div>
          <button onClick={refresh} aria-label="Atualizar entregas"><RefreshCw size={18} /> Atualizar</button>
          <button onClick={onLogout}><LogOut size={18} /> Sair</button>
        </div>
      </header>
      <section className="courier-main">
        <header className="staff-orders__heading"><div><span className="checkout__eyebrow">MINHAS ROTAS</span><h1 className="script">Entregas atribuídas</h1></div><strong>{orders.length} ativas</strong></header>
        {error && <p className="staff-error" role="alert">{error}</p>}
        {notice && <p className="staff-notice" role="status">{notice}</p>}
        {loading && <p className="staff-muted">Carregando entregas…</p>}
        {!loading && orders.length === 0 && <p className="staff-empty">Você não tem entregas atribuídas no momento.</p>}
        {orders.map((order) => (
          <OrderDetails key={order.id} order={order}>
            <div className="courier-order__actions">
              {order.status === 'ready' && <button className="btn btn--yellow" disabled={busy === order.id} onClick={() => update(order, 'status', { status: 'out_for_delivery' })}>Saiu para entrega</button>}
              {order.status === 'out_for_delivery' && (
                <button className="btn btn--yellow" disabled={busy === order.id} onClick={() => update(order, 'status', { status: 'completed' })}>Marcar como entregue</button>
              )}
              {order.paymentStatus === 'pending' && order.courierPaymentAuthorized && order.status === 'out_for_delivery' && (
                <button className="btn btn--soft" disabled={busy === order.id} onClick={() => update(order, 'payment', {})}>Confirmar recebimento</button>
              )}
              {order.paymentStatus === 'pending' && !order.courierPaymentAuthorized && <small>A cobrança deve ser confirmada pela equipe.</small>}
            </div>
          </OrderDetails>
        ))}
      </section>
    </main>
  )
}
