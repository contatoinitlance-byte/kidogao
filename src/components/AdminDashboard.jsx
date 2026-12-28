import { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, LogOut, RefreshCw, Store } from 'lucide-react'
import { api } from '../api.js'
import OrderDetails from './OrderDetails.jsx'
import { brl } from '../data/menu.js'

const tabs = [
  ['pending', 'Pendentes'],
  ['paid', 'Pagos'],
  ['history', 'Concluídos'],
  ['products', 'Produtos'],
  ['reports', 'Relatórios'],
  ['couriers', 'Entregadores'],
  ['security', 'Segurança'],
]
const nextStatus = {
  pending: ['preparing', 'Iniciar preparo'],
  preparing: ['ready', 'Marcar como pronto'],
  ready: ['out_for_delivery', 'Saiu para entrega'],
  out_for_delivery: ['completed', 'Marcar como concluído'],
}
const paymentMethodLabels = { cash: 'Dinheiro', pix: 'Pix', credit: 'Cartão de crédito', debit: 'Cartão de débito' }
const paymentStatusLabels = { none: 'Criado', pending: 'Pendente', paid: 'Pago' }
const today = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function DashboardHeader({ user, orders, onReports, onLogout }) {
  const pending = orders.filter((order) => order.paymentStatus === 'pending' && order.status !== 'cancelled').length
  const activePaid = orders.filter((order) => order.paymentStatus === 'paid' && !['completed', 'cancelled'].includes(order.status)).length
  const deliveries = orders.filter((order) => order.fulfillment === 'delivery' && !['completed', 'cancelled'].includes(order.status)).length

  return (
    <header className="staff-header">
      <div className="staff-header__brand">
        <span className="staff-header__icon"><Store size={22} /></span>
        <div><span>ÁREA ADMINISTRATIVA</span><strong>Kidogão</strong></div>
      </div>
      <div className="staff-header__summary">
        <span><b>{pending}</b> pendentes</span>
        <span><b>{activePaid}</b> pagos em andamento</span>
        <span><b>{deliveries}</b> entregas ativas</span>
      </div>
      <div className="staff-header__actions">
        <button onClick={onReports}><BarChart3 size={18} /> Relatórios</button>
        <span className="staff-header__user">{user.username}</span>
        <button onClick={onLogout}><LogOut size={18} /> Sair</button>
      </div>
    </header>
  )
}

function Metric({ label, value, detail }) {
  return <article className="report-metric"><span>{label}</span><strong>{value}</strong>{detail && <small>{detail}</small>}</article>
}

function ReportsPanel({ report, period, setPeriod, date, setDate, loading, error }) {
  const maxRevenue = Math.max(1, ...(report?.salesByDay || []).map((day) => day.revenue_cents))
  const maxOrders = Math.max(1, ...(report?.salesByDay || []).map((day) => day.order_count))
  const periodInputType = period === 'month' ? 'month' : 'date'
  const inputValue = period === 'month' ? date.slice(0, 7) : date
  const comparisonLabel = period === 'day' ? 'hoje x dia anterior' : period === 'week' ? 'semana x semana anterior' : 'mês x mês anterior'

  return (
    <section className="reports">
      <header className="reports__heading">
        <div><span className="checkout__eyebrow">VISÃO FINANCEIRA</span><h2 className="script">Relatórios e vendas</h2></div>
        <div className="reports__filters">
          <label htmlFor="report-period">Período</label>
          <select id="report-period" value={period} onChange={(event) => setPeriod(event.target.value)}>
            <option value="day">Diário</option><option value="week">Semanal</option><option value="month">Mensal</option>
          </select>
          <label htmlFor="report-date">Data de referência</label>
          <input id="report-date" type={periodInputType} value={inputValue} onChange={(event) => setDate(period === 'month' ? `${event.target.value}-01` : event.target.value)} />
        </div>
      </header>
      {error && <p className="staff-error" role="alert">{error}</p>}
      {loading && <p className="staff-muted">Atualizando relatório…</p>}
      {report && (
        <>
          <div className="reports__metrics">
            <Metric label={period === 'month' ? 'Faturamento do mês' : 'Total recebido'} value={brl(report.current.revenueCents / 100)} />
            <Metric label="Pedidos" value={report.current.orders} detail={`${report.current.paid} pagos · ${report.current.pending} pendentes`} />
            <Metric label="Ticket médio pago" value={brl(report.current.averageTicketCents / 100)} />
            <Metric label="Variação do faturamento" value={report.comparison.revenuePercent === null ? '—' : `${report.comparison.revenuePercent > 0 ? '+' : ''}${report.comparison.revenuePercent}%`} detail={comparisonLabel} />
            <Metric label="Variação na quantidade" value={report.comparison.ordersPercent === null ? '—' : `${report.comparison.ordersPercent > 0 ? '+' : ''}${report.comparison.ordersPercent}%`} detail={comparisonLabel} />
          </div>
          <div className="reports__grid">
            <section className="reports__card">
              <h3>Recebimento e pedidos por dia</h3>
              {report.salesByDay.length === 0 ? <p className="staff-muted">Nenhuma venda paga no período.</p> : (
                <div className="reports__bars">
                  {report.salesByDay.map((day) => (
                    <div className={`reports__bar-row${day.order_count === maxOrders ? ' is-busiest' : ''}`} key={day.day}>
                      <span>{new Date(`${day.day}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span>
                      <div className="reports__bar-track"><i style={{ width: `${Math.max(3, day.revenue_cents / maxRevenue * 100)}%` }} /></div>
                      <strong>{brl(day.revenue_cents / 100)} <small>{day.order_count} pedido(s)</small></strong>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="reports__card">
              <h3>Formas de pagamento confirmadas</h3>
              {report.paymentMethods.length === 0 ? <p className="staff-muted">Ainda não há pagamentos confirmados.</p> : (
                <ul className="reports__payments">
                  {report.paymentMethods.map((method) => (
                    <li key={method.payment_method}><span>{method.label} <small>({method.order_count})</small></span><strong>{brl(method.revenue_cents / 100)}</strong></li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          <section className="reports__card reports__details">
            <h3>Detalhamento do período</h3>
            <div className="staff-table-wrap">
              <table className="staff-table">
                <thead><tr><th>Código</th><th>Cliente</th><th>Data</th><th>Pagamento</th><th>Status</th><th>Valor</th></tr></thead>
                <tbody>{report.orders.map((order) => (
                  <tr key={order.id}>
                    <td>{order.code}</td><td>{order.customerName}</td><td>{new Date(order.createdAt).toLocaleString('pt-BR')}</td>
                    <td>{order.paymentMethodLabel}</td><td>{order.paymentStatus === 'paid' ? 'Pago' : 'Pendente'}</td><td>{brl(order.totalCents / 100)}</td>
                  </tr>
                ))}</tbody>
              </table>
              {report.orders.length === 0 && <p className="staff-muted">Nenhum pedido no período.</p>}
            </div>
          </section>
        </>
      )}
    </section>
  )
}

export default function AdminDashboard({ user, onLogout }) {
  const [tab, setTab] = useState('pending')
  const [orders, setOrders] = useState([])
  const [couriers, setCouriers] = useState([])
  const [catalogProducts, setCatalogProducts] = useState([])
  const [report, setReport] = useState(null)
  const [period, setPeriod] = useState('day')
  const [date, setDate] = useState(today)
  const [productName, setProductName] = useState('')
  const [productDescription, setProductDescription] = useState('')
  const [productCategory, setProductCategory] = useState('lanches')
  const [productPrice, setProductPrice] = useState('')
  const [courierUsername, setCourierUsername] = useState('')
  const [courierPassword, setCourierPassword] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    try {
      if (tab === 'reports') {
        const queryDate = period === 'month' ? `${date.slice(0, 7)}-01` : date
        const result = await api(`/api/admin/reports?period=${period}&date=${queryDate}`)
        setReport(result)
      } else if (tab === 'products') {
        const result = await api('/api/admin/products')
        setCatalogProducts(result.products)
      } else {
        const [orderResult, courierResult] = await Promise.all([
          api('/api/admin/orders'),
          api('/api/admin/couriers'),
        ])
        setOrders(orderResult.orders)
        setCouriers(courierResult.couriers)
      }
      setError('')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setLoading(false)
    }
  }, [tab, period, date])

  useEffect(() => {
    setLoading(true)
    refresh()
    const timer = window.setInterval(refresh, 10000)
    return () => window.clearInterval(timer)
  }, [refresh])

  const updateOrder = async (order, action, body) => {
    setBusy(order.id)
    setError('')
    setNotice('')
    try {
      await api(`/api/admin/orders/${encodeURIComponent(order.id)}/${action}`, { method: 'PATCH', body })
      await refresh()
      setNotice(`Pedido ${order.code} atualizado.`)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy('')
    }
  }

  const createCourier = async (event) => {
    event.preventDefault()
    setBusy('courier')
    setError('')
    setNotice('')
    try {
      await api('/api/admin/couriers', { method: 'POST', body: { username: courierUsername, password: courierPassword } })
      setCourierUsername('')
      setCourierPassword('')
      await refresh()
      setNotice('Entregador cadastrado.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy('')
    }
  }

  const createProduct = async (event) => {
    event.preventDefault()
    setBusy('product')
    setError('')
    setNotice('')
    try {
      await api('/api/admin/products', {
        method: 'POST',
        body: {
          name: productName,
          description: productDescription,
          category: productCategory,
          price: Number(productPrice.replace(',', '.')),
        },
      })
      setProductName('')
      setProductDescription('')
      setProductCategory('lanches')
      setProductPrice('')
      await refresh()
      setNotice('Produto cadastrado no cardápio.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy('')
    }
  }

  const removeProduct = async (product) => {
    if (!window.confirm(`Remover ${product.name} do cardápio?`)) return
    setBusy(`product-${product.id}`)
    setError('')
    setNotice('')
    try {
      await api(`/api/admin/products/${encodeURIComponent(product.id)}`, { method: 'DELETE' })
      await refresh()
      setNotice(`${product.name} foi removido do cardápio.`)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy('')
    }
  }

  const changePassword = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')
    if (newPassword !== confirmPassword) {
      setError('A confirmação da nova senha não confere.')
      return
    }
    setBusy('security')
    try {
      await api('/api/admin/password', {
        method: 'PATCH',
        body: { currentPassword, newPassword },
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setNotice('Senha atualizada. As outras sessões administrativas foram encerradas.')
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy('')
    }
  }

  const lists = useMemo(() => ({
    pending: orders.filter((order) => order.paymentStatus === 'pending' && order.status !== 'cancelled'),
    paid: orders.filter((order) => order.paymentStatus === 'paid' && !['completed', 'cancelled'].includes(order.status)),
    history: orders.filter((order) => ['completed', 'cancelled'].includes(order.status)),
  }), [orders])

  return (
    <main className="staff-app">
      <DashboardHeader user={user} orders={orders} onReports={() => setTab('reports')} onLogout={onLogout} />
      <div className="staff-main">
        <nav className="staff-tabs" aria-label="Gestão administrativa">
          {tabs.map(([id, label]) => (
            <button key={id} className={tab === id ? 'is-active' : ''} onClick={() => setTab(id)}>{label}</button>
          ))}
          <button className="staff-tabs__refresh" onClick={refresh} aria-label="Atualizar pedidos"><RefreshCw size={18} /></button>
        </nav>

        {error && <p className="staff-error" role="alert">{error}</p>}
        {notice && <p className="staff-notice" role="status">{notice}</p>}
        {loading && <p className="staff-muted">Carregando…</p>}

        {tab === 'reports' && <ReportsPanel report={report} period={period} setPeriod={setPeriod} date={date} setDate={setDate} loading={loading} error={error} />}

        {['pending', 'paid', 'history'].includes(tab) && !loading && (
          <section className="staff-orders">
            <header><div><span className="checkout__eyebrow">GESTÃO DE PEDIDOS</span><h1 className="script">{tabs.find(([id]) => id === tab)?.[1]}</h1></div><strong>{lists[tab].length} pedidos</strong></header>
            {lists[tab].length ? lists[tab].map((order) => (
              <OrderDetails key={order.id} order={order}>
                <div className="staff-order__controls">
                  {order.paymentStatus === 'pending' && order.status !== 'cancelled' && (
                    <button className="btn btn--yellow" disabled={busy === order.id} onClick={() => updateOrder(order, 'payment', {})}>Marcar como pago</button>
                  )}
                  {nextStatus[order.status] && (
                    <button className="btn btn--soft" disabled={busy === order.id} onClick={() => {
                      const next = order.status === 'ready' && order.fulfillment === 'pickup' ? ['completed', 'Concluir retirada'] : nextStatus[order.status]
                      updateOrder(order, 'status', { status: next[0] })
                    }}>{order.status === 'ready' && order.fulfillment === 'pickup' ? 'Concluir retirada' : nextStatus[order.status][1]}</button>
                  )}
                  {!['completed', 'cancelled'].includes(order.status) && (
                    <button className="btn btn--danger" disabled={busy === order.id} onClick={() => {
                    if (window.confirm(`Cancelar o pedido ${order.code}?`)) updateOrder(order, 'status', { status: 'cancelled' })
                    }}>Cancelar pedido</button>
                  )}
                  {order.fulfillment === 'delivery' && order.status !== 'completed' && order.status !== 'cancelled' && (
                    <div className="staff-order__assignment">
                      <label htmlFor={`courier-${order.id}`}>Entregador</label>
                      <select id={`courier-${order.id}`} value={order.assignedCourierId || ''} onChange={(event) => updateOrder(order, 'courier', {
                        assignedCourierId: event.target.value || null,
                      })}>
                        <option value="">Sem entregador</option>
                        {couriers.map((courier) => <option key={courier.id} value={courier.id}>{courier.username}</option>)}
                      </select>
                      {order.assignedCourierId && <small>O entregador poderá confirmar o pagamento durante a rota.</small>}
                    </div>
                  )}
                  {order.paymentHistory?.length > 0 && (
                    <details className="staff-order__history">
                      <summary>Histórico de pagamentos</summary>
                      <ul>{order.paymentHistory.map((event) => <li key={`${event.to_status}-${event.created_at}`}>{paymentStatusLabels[event.from_status] || event.from_status} → {paymentStatusLabels[event.to_status] || event.to_status} · {paymentMethodLabels[event.payment_method] || event.payment_method} · {event.changed_by || 'Cliente'} · {new Date(event.created_at).toLocaleString('pt-BR')}</li>)}</ul>
                    </details>
                  )}
                </div>
              </OrderDetails>
            )) : <p className="staff-empty">Nenhum pedido nesta área.</p>}
          </section>
        )}

        {tab === 'products' && !loading && (
          <section className="staff-orders">
            <header><div><span className="checkout__eyebrow">CARDÁPIO</span><h1 className="script">Produtos</h1></div><strong>{catalogProducts.length} ativos</strong></header>
            <form className="courier-form product-form" onSubmit={createProduct}>
              <h2>Cadastrar um produto</h2>
              <label htmlFor="product-name">Nome do lanche ou produto</label>
              <input id="product-name" required maxLength="100" value={productName} onChange={(event) => setProductName(event.target.value)} />
              <label htmlFor="product-description">Descrição (opcional)</label>
              <textarea id="product-description" rows="3" maxLength="300" value={productDescription} onChange={(event) => setProductDescription(event.target.value)} />
              <label htmlFor="product-category">Categoria</label>
              <select id="product-category" required value={productCategory} onChange={(event) => setProductCategory(event.target.value)}>
                <option value="lanches">Lanches</option>
                <option value="pizzas">Pizzas</option>
                <option value="bebidas">Bebidas</option>
              </select>
              <label htmlFor="product-price">Preço (R$)</label>
              <input id="product-price" type="number" inputMode="decimal" min="0.01" max="10000" step="0.01" required value={productPrice} onChange={(event) => setProductPrice(event.target.value)} />
              <button className="btn btn--yellow" disabled={busy === 'product'}>{busy === 'product' ? 'Salvando…' : 'Adicionar ao cardápio'}</button>
            </form>
            <div className="product-admin-list">
              {catalogProducts.map((product) => (
                <article className="product-admin-card" key={product.id}>
                  <div>
                    <span className="product-admin-card__category">{({ lanches: 'Lanche', pizzas: 'Pizza', bebidas: 'Bebida' })[product.category]}</span>
                    <h2>{product.name}</h2>
                    {product.description && <p>{product.description}</p>}
                    <strong>{brl(product.price)}</strong>
                  </div>
                  <button
                    type="button"
                    className="btn--danger"
                    disabled={busy === `product-${product.id}`}
                    onClick={() => removeProduct(product)}
                    aria-label={`Remover ${product.name} do cardápio`}
                  >
                    {busy === `product-${product.id}` ? 'Removendo…' : 'Remover'}
                  </button>
                </article>
              ))}
              {!catalogProducts.length && <p className="staff-empty">Ainda não há produtos ativos no cardápio.</p>}
            </div>
          </section>
        )}

        {tab === 'couriers' && !loading && (
          <section className="staff-orders">
            <header><div><span className="checkout__eyebrow">EQUIPE</span><h1 className="script">Entregadores</h1></div></header>
            <form className="courier-form" onSubmit={createCourier}>
              <h2>Cadastrar acesso de entregador</h2>
              <label htmlFor="courier-username">Identificador</label>
              <input id="courier-username" required maxLength="120" value={courierUsername} onChange={(event) => setCourierUsername(event.target.value)} />
              <label htmlFor="courier-password">Senha inicial (mínimo 12 caracteres)</label>
              <input id="courier-password" type="password" required minLength="12" value={courierPassword} onChange={(event) => setCourierPassword(event.target.value)} />
              <button className="btn btn--yellow" disabled={busy === 'courier'}>{busy === 'courier' ? 'Salvando…' : 'Cadastrar entregador'}</button>
            </form>
            <div className="courier-list">
              {couriers.map((courier) => <article key={courier.id}><strong>{courier.username}</strong><span>{courier.active_orders || 0} entregas ativas</span></article>)}
              {!couriers.length && <p className="staff-empty">Nenhum entregador cadastrado.</p>}
            </div>
          </section>
        )}

        {tab === 'security' && (
          <section className="staff-orders">
            <header><div><span className="checkout__eyebrow">PROTEÇÃO DA CONTA</span><h1 className="script">Segurança</h1></div></header>
            <form className="courier-form" onSubmit={changePassword}>
              <h2>Alterar senha administrativa</h2>
              <label htmlFor="current-admin-password">Senha atual</label>
              <input id="current-admin-password" type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
              <label htmlFor="new-admin-password">Nova senha (mínimo 12 caracteres)</label>
              <input id="new-admin-password" type="password" autoComplete="new-password" required minLength="12" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
              <label htmlFor="confirm-admin-password">Confirme a nova senha</label>
              <input id="confirm-admin-password" type="password" autoComplete="new-password" required minLength="12" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
              <button className="btn btn--yellow" disabled={busy === 'security'}>{busy === 'security' ? 'Atualizando…' : 'Alterar senha'}</button>
            </form>
          </section>
        )}
      </div>
    </main>
  )
}
