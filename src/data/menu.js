import bebidaImage from '../images/bebidas-option-land.png'
import hamburguerImage from '../images/hamburguer-option-land.png'
import pizzaImage from '../images/pizza-hero.png'

export const categories = [
  { id: 'pizzas', label: 'Pizzas', icon: 'Pizza', img: pizzaImage },
  { id: 'lanches', label: 'Lanches', icon: 'Sandwich', img: hamburguerImage },
  { id: 'bebidas', label: 'Bebidas', icon: 'CupSoda', img: bebidaImage },
]
export const products = {
  pizzas: [
    { id: 'p1', name: 'Pizza de Calabresa', description: 'Molho da casa, calabresa e queijo', price: 49.9 },
    { id: 'p2', name: 'Pizza de Mussarela', description: 'Mussarela derretida e molho especial', price: 44.9 },
    { id: 'p3', name: 'Pizza de Pepperoni', description: 'Pepperoni, queijo e molho da casa', price: 54.9 },
  ],
  lanches: [
    { id: 'l1', name: 'X-Burger', description: 'Pão, hambúrguer e queijo', price: 22.9 },
    { id: 'l2', name: 'X-Bacon', description: 'Pão, hambúrguer, queijo e bacon', price: 27.9 },
    { id: 'l3', name: 'X-Tudo', description: 'Pão, hambúrguer, queijo e acompanhamentos', price: 32.9 },
  ],
  bebidas: [
    { id: 'b1', name: 'Refrigerante lata', description: 'Lata gelada de 350 ml', price: 6.5 },
    { id: 'b2', name: 'Suco de laranja', description: 'Suco natural feito na hora', price: 9.0 },
    { id: 'b3', name: 'Água mineral', description: 'Água mineral sem gás', price: 4.0 },
  ],
}
export const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
