import { useState } from 'react'
import { ArrowLeft, MapPin, Store } from 'lucide-react'
import { api } from '../api.js'
import { brl } from '../data/menu.js'

const paymentOptions = [
  ['cash', 'Dinheiro'],
  ['pix', 'Pix'],
  ['credit', 'Cartão de crédito'],
  ['debit', 'Cartão de débito'],
]

export default function CheckoutScreen({ cart, onChange, onBack, onPlaced }) {
  const [fulfillment, setFulfillment] = useState('pickup')
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [address, setAddress] = useState({ street: '', number: '', neighborhood: '', complement: '', reference: '' })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const items = Object.values(cart)
  const total = items.reduce((sum, item) => sum + item.product.price * item.qty, 0)

  const submitOrder = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const result = await api('/api/orders', {
        method: 'POST',
        body: {
          customerName,
          customerPhone,
          fulfillment,
          paymentMethod,
          address,
          items: items.map(({ product, qty }) => ({ id: product.id, quantity: qty })),
        },
      })
      onPlaced(result.order)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="checkout container">
      <button className="checkout__back" onClick={onBack}><ArrowLeft size={18} /> Voltar ao carrinho</button>
      <header className="checkout__header">
        <span className="checkout__eyebrow">RESUMO DO PEDIDO</span>
        <h1 className="script">Confira tudo antes de pedir</h1>
        <p>Confira seus produtos e informe como quer receber.</p>
      </header>

      <form className="checkout__layout" onSubmit={submitOrder}>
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
                    <button type="button" onClick={() => onChange(product.id, -1)} aria-label={`Remover um ${product.name}`}>−</button>
                    <b>{qty}</b>
                    <button type="button" onClick={() => onChange(product.id, 1)} aria-label={`Adicionar um ${product.name}`}>+</button>
                  </div>
                  <strong className="checkout__line-total">{brl(product.price * qty)}</strong>
                </li>
              ))}
            </ul>
          )}
          <div className="checkout__total"><span>Total do pedido</span><strong>{brl(total)}</strong></div>
        </section>

        <section className="checkout__card" aria-labelledby="checkout-details-title">
          <h2 id="checkout-details-title">Seus dados</h2>
          <div className="checkout__fields">
            <label htmlFor="customer-name">Nome completo</label>
            <input id="customer-name" autoComplete="name" maxLength="100" required value={customerName} onChange={(event) => setCustomerName(event.target.value)} />
            <label htmlFor="customer-phone">Telefone para contato</label>
            <input id="customer-phone" type="tel" autoComplete="tel" maxLength="30" required value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} />
          </div>

          <h2 className="checkout__section-heading">Como quer receber?</h2>
          <div className="checkout__choices">
            <button type="button" className={fulfillment === 'pickup' ? 'is-selected' : ''} onClick={() => setFulfillment('pickup')} aria-pressed={fulfillment === 'pickup'}>
              <Store size={20} /> Retirar no local
            </button>
            <button type="button" className={fulfillment === 'delivery' ? 'is-selected' : ''} onClick={() => setFulfillment('delivery')} aria-pressed={fulfillment === 'delivery'}>
              <MapPin size={20} /> Receber por entrega
            </button>
          </div>

          {fulfillment === 'delivery' ? (
            <div className="checkout__fields checkout__delivery-fields">
              <label htmlFor="delivery-street">Rua / avenida</label>
              <input id="delivery-street" autoComplete="address-line1" maxLength="160" required value={address.street} onChange={(event) => setAddress({ ...address, street: event.target.value })} />
              <label htmlFor="delivery-number">Número</label>
              <input id="delivery-number" maxLength="30" required value={address.number} onChange={(event) => setAddress({ ...address, number: event.target.value })} />
              <label htmlFor="delivery-neighborhood">Bairro</label>
              <input id="delivery-neighborhood" autoComplete="address-level3" maxLength="100" required value={address.neighborhood} onChange={(event) => setAddress({ ...address, neighborhood: event.target.value })} />
              <label htmlFor="delivery-complement">Complemento (opcional)</label>
              <input id="delivery-complement" maxLength="100" value={address.complement} onChange={(event) => setAddress({ ...address, complement: event.target.value })} />
              <label htmlFor="delivery-reference">Ponto de referência (opcional)</label>
              <textarea id="delivery-reference" rows="2" maxLength="160" value={address.reference} onChange={(event) => setAddress({ ...address, reference: event.target.value })} />
            </div>
          ) : (
            <p className="checkout__pickup">Você poderá retirar seu pedido no restaurante.</p>
          )}

          <fieldset className="checkout__payment">
            <legend>Forma de pagamento</legend>
            <div className="checkout__payment-options">
              {paymentOptions.map(([value, label]) => (
                <label key={value} className={paymentMethod === value ? 'is-selected' : ''}>
                  <input type="radio" name="payment-method" value={value} checked={paymentMethod === value} onChange={() => setPaymentMethod(value)} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          {error && <p className="checkout__error" role="alert">{error}</p>}
          <button className="btn btn--yellow btn--block checkout__submit" type="submit" disabled={submitting || items.length === 0}>
            {submitting ? 'Enviando pedido…' : 'Fazer pedido'}
          </button>
        </section>
      </form>
    </section>
  )
}
