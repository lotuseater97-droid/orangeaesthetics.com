/* v6: separately declared development and fresh task combinations. Known exact command vocabulary, new combinations/negative phrases and noise seeds. No human audio. */
export const TASKS=Object.freeze([
  {
    "lang": "en",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "what time do you open",
        "digit": "3"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "memberships",
    "service": null,
    "turns": [
      {
        "phrase": "membership options",
        "digit": "6"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "callback",
    "service": null,
    "turns": [
      {
        "phrase": "could someone give me a call",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "staff",
    "service": null,
    "turns": [
      {
        "phrase": "talk to a person",
        "digit": "0"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "xeomin",
    "turns": [
      {
        "phrase": "option two",
        "digit": "2"
      },
      {
        "phrase": "number three",
        "digit": "3"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "fillers",
    "turns": [
      {
        "phrase": "what are your prices",
        "digit": "2"
      },
      {
        "phrase": "dermal fillers",
        "digit": "4"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "prp",
    "turns": [
      {
        "phrase": "arrange a visit",
        "digit": "4"
      },
      {
        "phrase": "platelet rich plasma",
        "digit": "6"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "laser",
    "turns": [
      {
        "phrase": "number four",
        "digit": "4"
      },
      {
        "phrase": "option seven",
        "digit": "7"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "horario de atención",
        "digit": "3"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "memberships",
    "service": null,
    "turns": [
      {
        "phrase": "información de las membresías",
        "digit": "6"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "callback",
    "service": null,
    "turns": [
      {
        "phrase": "quiero que me llamen",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "staff",
    "service": null,
    "turns": [
      {
        "phrase": "hablar con una persona",
        "digit": "0"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "microneedling",
    "turns": [
      {
        "phrase": "opción dos",
        "digit": "2"
      },
      {
        "phrase": "número cinco",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "dysport",
    "turns": [
      {
        "phrase": "precios de tratamientos",
        "digit": "2"
      },
      {
        "phrase": "Dysport",
        "digit": "2"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "laser",
    "turns": [
      {
        "phrase": "quisiera hacer una cita",
        "digit": "4"
      },
      {
        "phrase": "depilación con láser",
        "digit": "7"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "iv",
    "turns": [
      {
        "phrase": "número cuatro",
        "digit": "4"
      },
      {
        "phrase": "terapia intravenosa",
        "digit": "8"
      }
    ]
  }
]);
export const NEGATIVES=Object.freeze([
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "My bus has number four"
  },
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "I have a blue notebook"
  },
  {
    "lang": "en",
    "phase": "price",
    "phrase": "I do not want either Botox or Xeomin"
  },
  {
    "lang": "en",
    "phase": "service",
    "phrase": "Two or three I cannot decide"
  },
  {
    "lang": "en",
    "phase": "number",
    "phrase": "four two zero two five five five zero one zero one"
  },
  {
    "lang": "en",
    "phase": "confirm",
    "phrase": "yes submit the request"
  },
  {
    "lang": "en",
    "phase": "price_confirm",
    "phrase": "number one"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "Mi autobús tiene el número cuatro"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "Tengo un cuaderno azul"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "No quiero ni Botox ni Xeomin"
  },
  {
    "lang": "es",
    "phase": "service",
    "phrase": "Dos o tres no puedo decidir"
  },
  {
    "lang": "es",
    "phase": "number",
    "phrase": "dos cero dos cinco cinco cinco cero uno cero uno"
  },
  {
    "lang": "es",
    "phase": "confirm",
    "phrase": "sí confirme la solicitud"
  },
  {
    "lang": "es",
    "phase": "price_confirm",
    "phrase": "número uno"
  }
]);
export const DEV_TASKS=Object.freeze([
  {
    "lang": "en",
    "kind": "callback",
    "service": null,
    "turns": [
      {
        "phrase": "call me back",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "botox",
    "turns": [
      {
        "phrase": "price",
        "digit": "2"
      },
      {
        "phrase": "Botox",
        "digit": "1"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "xeomin",
    "turns": [
      {
        "phrase": "four",
        "digit": "4"
      },
      {
        "phrase": "option three",
        "digit": "3"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "office hours",
        "digit": "3"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "fillers",
    "turns": [
      {
        "phrase": "solicitud de cita",
        "digit": "4"
      },
      {
        "phrase": "rellenos",
        "digit": "4"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "callback",
    "service": null,
    "turns": [
      {
        "phrase": "devolución de llamada",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "iv",
    "turns": [
      {
        "phrase": "dos",
        "digit": "2"
      },
      {
        "phrase": "suero",
        "digit": "8"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "nad",
    "turns": [
      {
        "phrase": "cuatro",
        "digit": "4"
      },
      {
        "phrase": "nueve",
        "digit": "9"
      }
    ]
  }
]);
export const DEV_NEGATIVES=Object.freeze([
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "I need to buy a bicycle"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "necesito comprar pan"
  },
  {
    "lang": "en",
    "phase": "confirm",
    "phrase": "number one"
  },
  {
    "lang": "es",
    "phase": "number",
    "phrase": "cinco cinco cinco"
  }
]);
