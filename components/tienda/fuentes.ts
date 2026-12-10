import { Bricolage_Grotesque, Cormorant_Garamond, Inter, Jost } from 'next/font/google'

/* Las letras de los 3 estilos. Ninguna se precarga: el navegador baja
   solo las del estilo que la tienda está mostrando. */

const cormorant = Cormorant_Garamond({ subsets: ['latin'], weight: ['400', '500'], display: 'swap', preload: false, variable: '--f-cormorant' })
const jost = Jost({ subsets: ['latin'], display: 'swap', preload: false, variable: '--f-jost' })
const inter = Inter({ subsets: ['latin'], display: 'swap', preload: false, variable: '--f-inter' })
const bricolage = Bricolage_Grotesque({ subsets: ['latin'], display: 'swap', preload: false, variable: '--f-bricolage' })

export const FUENTES_TIENDA = [cormorant.variable, jost.variable, inter.variable, bricolage.variable].join(' ')
