import { useState } from 'react'
import { ArrowLeft, MapPin, Store } from 'lucide-react'
import { brl } from '../data/menu.js'

export default function CheckoutScreen({ cart, onChange, onBack }) {
  const [fulfillment, setFulfillment] = useState('pickup')
  const [address, setAddress] = useState('')
  const [confirmedAddress, setConfirmedAddress] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const items = Object.values(cart)
  const total = items.reduce((sum, item) => sum + item.product.price * item.qty, 0)
  const orderNumber = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date())
  const canConfirm = items.length > 0 && (fulfillment === 'pickup' || confirmedAddress)

  return (
    <section className="checkout container">
      <button className="checkout__back" onClick={onBack}><ArrowLeft size={18} /> Voltar ao carrinho</button>
      <header className="checkout__header">
        <span className="checkout__eyebrow">RESUMO DO PEDIDO</span>
        <h1 className="script">Confira tudo antes de pedir</h1>
        <p>Pedido iniciado em {orderNumber}</p>
      </header>

      <div className="checkout__layout">
        <section className="checkout__card" aria-labelledby="checkout-items-title">
          <h2 id="checkout-items-title">Itens solicitados</h2>
          {items.length === 0 ? (
            <p className="checkout__empty">Seu carrinho está vazio.</p>
          ) : (
            <ul className="checkout__items">
              {items.map(({ product, qty }) => (
                <li key={product.id}>
                  <div>
                    <strong>{product.name}</strong>
                    <small>{brl(product.price)} cada</small>
                  </div>
                  <div className="qty">
                    <button onClick={() => onChange(product.id, -1)} aria-label={`Remover um ${product.name}`}>−</button>
                    <b>{qty}</b>
                    <button onClick={() => onChange(product.id, 1)} aria-label={`Adicionar um ${product.name}`}>+</button>
                  </div>
                  <strong className="checkout__line-total">{brl(product.price * qty)}</strong>
                </li>
              ))}
            </ul>
          )}
          <div className="checkout__total"><span>Total do pedido</span><strong>{brl(total)}</strong></div>
        </section>

        <section className="checkout__card" aria-labelledby="checkout-delivery-title">
          <h2 id="checkout-delivery-title">Como quer receber?</h2>
          <div className="checkout__choices">
            <button
              className={fulfillment === 'pickup' ? 'is-selected' : ''}
              onClick={() => { setFulfillment('pickup'); setConfirmedAddress(false) }}
              aria-pressed={fulfillment === 'pickup'}
            >
              <Store size={20} /> Retirar no local
            </button>
            <button
              className={fulfillment === 'delivery' ? 'is-selected' : ''}
              onClick={() => { setFulfillment('delivery'); setConfirmedAddress(false) }}
              aria-pressed={fulfillment === 'delivery'}
            >
              <MapPin size={20} /> Receber por entrega
            </button>
          </div>

          {fulfillment === 'pickup' ? (
            <p className="checkout__pickup">Você poderá retirar seu pedido no restaurante.</p>
          ) : (
            <div className="checkout__delivery">
              <label htmlFor="delivery-address">Endereço para entrega</label>
              <input
                id="delivery-address"
                type="text"
                autoComplete="street-address"
                placeholder="Rua, número, bairro e cidade"
                value={address}
                onChange={(event) => {
                  setAddress(event.target.value)
                  setConfirmedAddress(false)
                }}
              />
              {address.trim() && (
                <div className="checkout__map">
                  <iframe
                    title={`Prévia do mapa para ${address}`}
                    src={`https://maps.google.com/maps?q=${encodeURIComponent(address.trim())}&output=embed`}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  <button
                    className={`checkout__confirm-address${confirmedAddress ? ' is-confirmed' : ''}`}
                    onClick={() => setConfirmedAddress(true)}
                  >
                    {confirmedAddress ? 'Endereço confirmado' : 'Confirmar este endereço'}
                  </button>
                </div>
              )}
              {!confirmedAddress && address.trim() && <small className="checkout__hint">Confira o local no mapa e confirme o endereço.</small>}
            </div>
          )}

          <button
            className="btn btn--yellow btn--block checkout__submit"
            disabled={!canConfirm || submitted}
            onClick={() => setSubmitted(true)}
          >
            {submitted ? 'Pedido revisado' : 'Confirmar pedido'}
          </button>
          {submitted && (
            <p className="checkout__notice" role="status">
              Seus dados foram revisados. O envio do pedido ainda não está conectado.
            </p>
          )}
        </section>
      </div>
    </section>
  )
}
