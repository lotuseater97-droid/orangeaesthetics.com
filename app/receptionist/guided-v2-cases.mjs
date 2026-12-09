/* Frozen v2 synthetic evaluation. Guided command tasks and unseen free phrasing are separate populations. */
export const CASES=Object.freeze([
  {
    "lang": "en",
    "group": "prompted",
    "phase": "menu",
    "phrase": "pricing",
    "intent": "price"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "menu",
    "phrase": "business hours",
    "intent": "hours"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "menu",
    "phrase": "callback",
    "intent": "callback"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "menu",
    "phrase": "appointment",
    "intent": "service"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "menu",
    "phrase": "membership",
    "intent": "membership"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "menu",
    "phrase": "staff",
    "intent": "handoff"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "price",
    "phrase": "dermal fillers",
    "intent": "price",
    "service": "fillers"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "price",
    "phrase": "laser hair removal",
    "intent": "price",
    "service": "laser"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "price",
    "phrase": "Xeomin",
    "intent": "price",
    "service": "xeomin"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "service",
    "phrase": "platelet rich plasma",
    "intent": "service",
    "service": "prp"
  },
  {
    "lang": "en",
    "group": "prompted",
    "phase": "service",
    "phrase": "micro needling",
    "intent": "service",
    "service": "microneedling"
  },
  {
    "lang": "en",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "Would you be able to ring me tomorrow",
    "intent": "callback"
  },
  {
    "lang": "en",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "What time does the office shut",
    "intent": "hours"
  },
  {
    "lang": "en",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "I would like to speak with somebody",
    "intent": "handoff"
  },
  {
    "lang": "en",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "Could I get information on your membership plans",
    "intent": "membership"
  },
  {
    "lang": "en",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "I am having trouble breathing",
    "intent": "emergency"
  },
  {
    "lang": "en",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "Is there a fee for fillers",
    "intent": "price",
    "service": "fillers"
  },
  {
    "lang": "en",
    "group": "negative",
    "phase": "menu",
    "phrase": "My neighbor bought a bicycle",
    "intent": "unknown"
  },
  {
    "lang": "en",
    "group": "negative",
    "phase": "menu",
    "phrase": "The television is broken",
    "intent": "unknown"
  },
  {
    "lang": "en",
    "group": "negative",
    "phase": "menu",
    "phrase": "We should have lunch tomorrow",
    "intent": "unknown"
  },
  {
    "lang": "en",
    "group": "negative",
    "phase": "menu",
    "phrase": "The price of petrol went up",
    "intent": "unknown"
  },
  {
    "lang": "en",
    "group": "negative",
    "phase": "price",
    "phrase": "I have a blue car",
    "intent": "unknown"
  },
  {
    "lang": "en",
    "group": "negative",
    "phase": "price",
    "phrase": "Both Botox and Dysport",
    "intent": "unknown"
  },
  {
    "lang": "en",
    "group": "negative",
    "phase": "confirm",
    "phrase": "yes",
    "intent": "unknown"
  },
  {
    "lang": "en",
    "group": "negative",
    "phase": "confirm",
    "phrase": "number one",
    "intent": "unknown"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "menu",
    "phrase": "precios",
    "intent": "price"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "menu",
    "phrase": "horario de atención",
    "intent": "hours"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "menu",
    "phrase": "llamada",
    "intent": "callback"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "menu",
    "phrase": "cita",
    "intent": "service"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "menu",
    "phrase": "membresías",
    "intent": "membership"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "menu",
    "phrase": "recepcionista",
    "intent": "handoff"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "price",
    "phrase": "rellenos dérmicos",
    "intent": "price",
    "service": "fillers"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "price",
    "phrase": "depilación con láser",
    "intent": "price",
    "service": "laser"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "price",
    "phrase": "Dysport",
    "intent": "price",
    "service": "dysport"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "service",
    "phrase": "plasma rico en plaquetas",
    "intent": "service",
    "service": "prp"
  },
  {
    "lang": "es",
    "group": "prompted",
    "phase": "service",
    "phrase": "micro agujas",
    "intent": "service",
    "service": "microneedling"
  },
  {
    "lang": "es",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "Me gustaría que alguien me telefoneara",
    "intent": "callback"
  },
  {
    "lang": "es",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "Hasta qué hora atienden al público",
    "intent": "hours"
  },
  {
    "lang": "es",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "Necesito conversar con una persona",
    "intent": "handoff"
  },
  {
    "lang": "es",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "Qué incluye el plan mensual",
    "intent": "membership"
  },
  {
    "lang": "es",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "No estoy respirando bien",
    "intent": "emergency"
  },
  {
    "lang": "es",
    "group": "unprompted",
    "phase": "menu",
    "phrase": "Quisiera saber cuánto cobran por rellenos",
    "intent": "price",
    "service": "fillers"
  },
  {
    "lang": "es",
    "group": "negative",
    "phase": "menu",
    "phrase": "Mi vecino compró una bicicleta",
    "intent": "unknown"
  },
  {
    "lang": "es",
    "group": "negative",
    "phase": "menu",
    "phrase": "La televisión está rota",
    "intent": "unknown"
  },
  {
    "lang": "es",
    "group": "negative",
    "phase": "menu",
    "phrase": "Vamos a almorzar mañana",
    "intent": "unknown"
  },
  {
    "lang": "es",
    "group": "negative",
    "phase": "menu",
    "phrase": "Subió el precio de la gasolina",
    "intent": "unknown"
  },
  {
    "lang": "es",
    "group": "negative",
    "phase": "price",
    "phrase": "Tengo un automóvil azul",
    "intent": "unknown"
  },
  {
    "lang": "es",
    "group": "negative",
    "phase": "price",
    "phrase": "Botox y Dysport juntos",
    "intent": "unknown"
  },
  {
    "lang": "es",
    "group": "negative",
    "phase": "confirm",
    "phrase": "sí",
    "intent": "unknown"
  },
  {
    "lang": "es",
    "group": "negative",
    "phase": "confirm",
    "phrase": "número uno",
    "intent": "unknown"
  }
].map(Object.freeze));
