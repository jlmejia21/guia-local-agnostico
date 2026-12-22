import type { Itinerary, PlaceCategory } from '../types'

export const CATEGORY_META: Record<
  PlaceCategory,
  { label: string; emoji: string; chip: string }
> = {
  food: { label: 'Comer', emoji: '🍽️', chip: 'bg-terracotta/12 text-terracotta-deep' },
  market: { label: 'Mercado', emoji: '🧺', chip: 'bg-ochre/25 text-ink' },
  culture: { label: 'Cultura', emoji: '🏛️', chip: 'bg-forest/10 text-forest' },
  nature: { label: 'Naturaleza', emoji: '🌊', chip: 'bg-sage/30 text-forest' },
  night: { label: 'Noche', emoji: '🍸', chip: 'bg-ink/10 text-ink' },
  walk: { label: 'A pie', emoji: '🚶', chip: 'bg-paper-deep text-ink-soft' },
}

export const ITINERARIES: Record<string, Itinerary> = {
  'lima-2-dias': {
    id: 'lima-2-dias',
    title: 'Dos días en Lima: mar, historia y sabor',
    subtitle: 'El Centro Histórico a pie y una tarde de Barranco a Miraflores mirando al Pacífico',
    city: 'Lima',
    region: 'Lima, Perú',
    budget: '≈ S/ 650 por persona',
    tags: ['A pie', 'Gastronomía', 'Cultura', 'Barato'],
    intro:
      'Un plan pensado para exprimir dos días en Lima sin prisas: mañanas para caminar entre balcones y plazas, tardes frente al mar y noches para un pisco sour. Todo está a distancia caminable salvo el salto del Centro a la costa.',
    days: [
      {
        day: 1,
        title: 'El Centro Histórico a pie',
        summary:
          'Plazas, balcones y bares centenarios. La mejor forma de entender Lima es caminarla sin apuro.',
        places: [
          {
            id: 'l1',
            name: 'Plaza San Martín',
            category: 'walk',
            description:
              'El corazón del centro: palmeras, balcones y la estatua de San Martín. El punto perfecto para empezar a caminar.',
            tip: 'Mira los balcones de los edificios y el techo del Hotel Bolívar; a primera hora hay poca gente.',
            time: '9:00',
            duration: '30 min',
            cost: 'Gratis',
            lat: -12.0516,
            lng: -77.0344,
          },
          {
            id: 'l2',
            name: 'Bar Cordano',
            category: 'food',
            description:
              'Un bar centenario con barra de madera y meseros de toda la vida, a unos pasos de la Casa de Gobierno.',
            tip: 'Pide un café pasado o un sánguche de chicharrón. Es pequeño, así que a media mañana se está mejor.',
            time: '10:00',
            duration: '45 min',
            cost: '$',
            lat: -12.0457,
            lng: -77.0299,
          },
          {
            id: 'l3',
            name: 'Plaza Mayor de Lima',
            category: 'culture',
            description:
              'La plaza fundacional de la ciudad, rodeada por el Palacio de Gobierno, la Catedral y el Palacio Municipal.',
            tip: 'Asómate a la Casa del Oidor, en la esquina noreste, y fíjate en los balcones tallados.',
            time: '11:00',
            duration: '40 min',
            cost: 'Gratis',
            lat: -12.0464,
            lng: -77.0299,
          },
          {
            id: 'l4',
            name: 'Basílica de San Francisco',
            category: 'culture',
            description:
              'Joyela del barroco limeño. Debajo del templo se esconden las catacumbas que recorren los antiguos cementerios.',
            tip: 'Entra con guía: el recorrido por las catacumbas es lo mejor y está incluido en la entrada.',
            time: '12:15',
            duration: '1 h',
            cost: '$',
            lat: -12.0452,
            lng: -77.0328,
          },
          {
            id: 'l5',
            name: 'Alameda Chabuca Granda',
            category: 'walk',
            description:
              'Un paseo frente al río Rímac con vista al Puente de Piedra y la Casa de la Cultura. Un respiro en medio del centro.',
            tip: 'Prueba un picarón o un turrón en los puestos y sigue caminando hacia el Barrio Chino.',
            time: '13:30',
            duration: '45 min',
            cost: 'Gratis',
            lat: -12.0448,
            lng: -77.0316,
          },
          {
            id: 'l6',
            name: 'Barrio Chino',
            category: 'food',
            description:
              'El barrio chino más antiguo de Latinoamérica: callejones con carteles en chino, chifas, tiendas y puestos de dim sum.',
            tip: 'Almuerza en una chifa clásica o pide algo al paso. Lleva efectivo para las tiendas pequeñas.',
            time: '14:30',
            duration: '1 h',
            cost: '$$',
            lat: -12.0503,
            lng: -77.0295,
          },
        ],
      },
      {
        day: 2,
        title: 'Barranco, Miraflores y el Pacífico',
        summary:
          'Bohemia, el Puente de los Suspiros y un atardecer frente al mar. El día más fotogénico del viaje.',
        places: [
          {
            id: 'l7',
            name: 'Puente de los Suspiros',
            category: 'culture',
            description:
              'El puente de madera más famoso de Barranco, escondido entre casonas de colores y jacarandas.',
            tip: 'Pide un deseo al cruzarlo y asómate a la Bajada de Baños. A las 9:30 está tranquilo.',
            time: '9:30',
            duration: '30 min',
            cost: 'Gratis',
            lat: -12.145,
            lng: -77.0225,
          },
          {
            id: 'l8',
            name: 'Bajada de Baños',
            category: 'walk',
            description:
              'Un pasaje bohemio con murales, barranquines y una vista al mar que aparece de repente entre las casas.',
            tip: 'Baja con calma y prueba un helado artesanal. Los fines de semana hay más ambiente.',
            time: '10:15',
            duration: '45 min',
            cost: 'Gratis',
            lat: -12.1462,
            lng: -77.0243,
          },
          {
            id: 'l9',
            name: 'Café de especialidad en Barranco',
            category: 'food',
            description:
              'Café peruano de origen (Junín, Cajamarca, Amazonas) en un patio barranquino. La pausa perfecta a media mañana.',
            tip: 'Pide un filtrado de origen y acompaña con una torta de lúcuma.',
            time: '11:15',
            duration: '45 min',
            cost: '$',
            lat: -12.1444,
            lng: -77.0258,
          },
          {
            id: 'l10',
            name: 'Ceviche en Miraflores',
            category: 'food',
            description:
              'Cevichería de referencia en Miraflores: pescado fresco, leche de tigre y clásicos de la cocina marina peruana.',
            tip: 'Llega al abrir o antes de las 13:00, no aceptan reservas y se llena. Prueba el ceviche clásico.',
            time: '13:15',
            duration: '1 h',
            cost: '$$',
            lat: -12.1215,
            lng: -77.034,
          },
          {
            id: 'l11',
            name: 'Malecón de Miraflores',
            category: 'nature',
            description:
              'Acantilados, parques y una ciclovía frente al Pacífico. El paseo más bonito de la ciudad a cualquier hora.',
            tip: 'Camina hacia el Parque del Amor al atardecer o alquila una bici un rato.',
            time: '16:00',
            duration: '1 h',
            cost: 'Gratis',
            lat: -12.128,
            lng: -77.035,
          },
          {
            id: 'l12',
            name: 'Parque del Amor',
            category: 'walk',
            description:
              'Un parque con muros de mosaicos, bancas en forma de corazón y la mejor vista del atardecer sobre el Pacífico.',
            tip: 'Quédate hasta que se esconda el sol. Si hay viento, los parapentistas cruzan el cielo.',
            time: '17:15',
            duration: '45 min',
            cost: 'Gratis',
            lat: -12.1267,
            lng: -77.0375,
          },
          {
            id: 'l13',
            name: 'Larcomar',
            category: 'night',
            description:
              'Un centro comercial incrustado en el acantilado, con restaurantes, tiendas y terrazas mirando al mar.',
            tip: 'Cierra el día cenando con vista al Pacífico y pide un pisco sour para el brindis final.',
            time: '18:30',
            duration: '1.5 h',
            cost: '$$',
            lat: -12.1317,
            lng: -77.0308,
          },
        ],
      },
    ],
  },
  'lima-gastronomico': {
    id: 'lima-gastronomico',
    title: 'Ruta gastronómica por Lima en un día',
    subtitle: 'Del mercado de Surquillo al pisco sour en Barranco',
    city: 'Lima',
    region: 'Lima, Perú',
    budget: '≈ S/ 280 por persona',
    tags: ['Sabores', 'Un día', 'A pie', 'Con amigos'],
    intro:
      'Si solo tienes un día y te interesa la comida, esta ruta es para ti: desayuno de mercado en Surquillo, ceviche al mediodía en Miraflores, café de especialidad en Barranco y un pisco sour para cerrar. Todo caminando o con trayectos cortos en taxi.',
    days: [
      {
        day: 1,
        title: 'Mercados, ceviche y pisco',
        summary: 'Cuatro paradas, cero prisa y muchos sabores peruanos de por medio.',
        places: [
          {
            id: 'g1',
            name: 'Mercado de Surquillo',
            category: 'market',
            description:
              'Desayuno de campeones: jugos frescos, tamales, chicharrón y frutas que no conocías. El mercado más local de la ciudad.',
            tip: 'Ve con hambre y efectivo. Empieza por el pasillo de los jugos y luego pide un tamal.',
            time: '8:30',
            duration: '45 min',
            cost: '$',
            lat: -12.1148,
            lng: -77.024,
          },
          {
            id: 'g2',
            name: 'Ceviche en Miraflores',
            category: 'food',
            description:
              'Cevichería de referencia en Miraflores: pescado del día, leche de tigre y clásicos marinos peruanos.',
            tip: 'Llega al abrir o antes de las 13:00. Prueba el ceviche clásico y comparte una leche de tigre.',
            time: '13:00',
            duration: '1 h',
            cost: '$$',
            lat: -12.1215,
            lng: -77.034,
          },
          {
            id: 'g3',
            name: 'Café de especialidad en Barranco',
            category: 'walk',
            description:
              'Café peruano de origen en un patio tranquilo de Barranco. Buena pausa a media tarde.',
            tip: 'Pide un filtrado de origen y prueba la torta de lúcuma.',
            time: '16:30',
            duration: '45 min',
            cost: '$',
            lat: -12.1444,
            lng: -77.0258,
          },
          {
            id: 'g4',
            name: 'Pisco bar en Barranco',
            category: 'night',
            description:
              'Barra de piscos y chilcanos para cerrar el día escuchando música en Barranco.',
            tip: 'Pide el pisco sour clásico y comparte; pregunta por los piscos de la casa.',
            time: '19:30',
            duration: '1.5 h',
            cost: '$$',
            lat: -12.1436,
            lng: -77.0215,
          },
        ],
      },
    ],
  },
}

export const WELCOME_CHIPS = [
  { label: 'Ruta de 2 días', prompt: 'Arma una ruta de 2 días en Lima' },
  { label: 'Solo comer', prompt: 'Ruta gastronómica de un día' },
  { label: 'Desayunar', prompt: '¿Dónde desayunar en el centro?' },
  { label: 'Clima', prompt: '¿Qué clima hará este fin de semana?' },
]

export const TOOL_LABELS = {
  guide: 'Buscando en tu guía local',
  weather: 'Consultando el clima',
  events: 'Buscando eventos y horarios',
} as const

/** Respuesta simulada del agente: tools que se "ejecutan" + texto + itinerario opcional. */
export function planReply(input: string): {
  tools: string[]
  reply: string
  itineraryId?: string
} {
  const text = input.toLowerCase()

  if (/(gastron|sabores|comer|comida|ceviche|pisco|tacos|mezcal)/.test(text) && /(ruta|d[ií]a|recorrido|itinerario|plan)/.test(text)) {
    return {
      tools: [TOOL_LABELS.guide, TOOL_LABELS.events],
      reply:
        'Listo: te armé una **ruta gastronómica de un día** que va del desayuno en el Mercado de Surquillo a un pisco sour en Barranco, con ceviche al mediodía en Miraflores. Todo se hace caminando o con taxis cortos.\n\nSi quieres, cambio la parada del café por un paseo por el Malecón antes del atardecer.',
      itineraryId: 'lima-gastronomico',
    }
  }

  if (/(clima|lluvia|llover|tiempo|calor|fr[ií]o|neblina|bruma)/.test(text)) {
    return {
      tools: [TOOL_LABELS.weather],
      reply:
        'En esta época Lima amanece con **bruma o neblina** (17–19 °C) y sube a 24–26 °C por la tarde. La lluvia es prácticamente inexistente, así que el plan no se cae por mal tiempo.\n\nLleva una capa ligera para la mañana y protección solar: la brisa del mar engaña.',
    }
  }

  if (/(ruta|itinerario|plan|d[ií]as|qu[eé] hago|escapada)/.test(text)) {
    return {
      tools: [TOOL_LABELS.guide, TOOL_LABELS.weather, TOOL_LABELS.events],
      reply:
        'Te armé una ruta de **dos días** que combina el Centro Histórico a pie con una tarde de Barranco a Miraflores mirando al Pacífico. La idea es caminar por la mañana, descansar después del almuerzo y guardar el atardecer para el Malecón.\n\nOjo con el **Día 2**: empieza temprano en Barranco, antes de que lleguen los grupos, y deja el Parque del Amor para la hora del sol. Te dejé paradas, tiempos y presupuesto en la ruta.',
      itineraryId: 'lima-2-dias',
    }
  }

  if (/(comer|comida|restaurante|desayun|ceviche|mercado|cenar|pisco)/.test(text)) {
    return {
      tools: [TOOL_LABELS.guide],
      reply:
        'Para desayunar, lo más local es un **jugo de frutas con tamal en el Mercado de Surquillo** (desde las 8:00). Si estás por el Centro, el **Bar Cordano** es parada obligada para un café pasado junto a la Casa de Gobierno.\n\nAl mediodía, un ceviche en Miraflores es el plan clásico; ve temprano porque se llena. ¿Te armo una ruta gastronómica de un día?',
    }
  }

  return {
    tools: [TOOL_LABELS.guide],
    reply:
      'Buena pregunta. En tu guía local tengo anotados mercados, cevicherías, bares de pisco y rutas a pie por el Centro Histórico, Barranco y Miraflores.\n\nCuéntame cuántos días tienes y qué te gustaría hacer (comer, caminar, historia o mar) y te armo algo a tu medida.',
  }
}
