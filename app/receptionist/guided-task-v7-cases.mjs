/* v7: predeclared new task combinations and negative phrases; dev includes observed v6/native failures. Known exact vocabulary, separate PCM/noise, not independent human acceptance. */
export const TASKS=Object.freeze([
  {
    "lang": "en",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "business hours",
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
        "phrase": "tell me about membership options",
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
        "phrase": "request a callback",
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
        "phrase": "connect me to a receptionist",
        "digit": "0"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "laser",
    "turns": [
      {
        "phrase": "treatment prices",
        "digit": "2"
      },
      {
        "phrase": "number seven",
        "digit": "7"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "microneedling",
    "turns": [
      {
        "phrase": "pricing",
        "digit": "2"
      },
      {
        "phrase": "micro needling",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "iv",
    "turns": [
      {
        "phrase": "schedule a visit",
        "digit": "4"
      },
      {
        "phrase": "intravenous therapy",
        "digit": "8"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "dysport",
    "turns": [
      {
        "phrase": "option four",
        "digit": "4"
      },
      {
        "phrase": "option two",
        "digit": "2"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "a qué hora abren",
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
        "phrase": "planes de membresía",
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
        "phrase": "podrían llamarme más tarde",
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
        "phrase": "comuníqueme con la recepcionista",
        "digit": "0"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "fillers",
    "turns": [
      {
        "phrase": "número dos",
        "digit": "2"
      },
      {
        "phrase": "rellenos dérmicos",
        "digit": "4"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "xeomin",
    "turns": [
      {
        "phrase": "cuánto cuesta",
        "digit": "2"
      },
      {
        "phrase": "opción tres",
        "digit": "3"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "prp",
    "turns": [
      {
        "phrase": "quiero una cita",
        "digit": "4"
      },
      {
        "phrase": "plasma rico en plaquetas",
        "digit": "6"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "microneedling",
    "turns": [
      {
        "phrase": "opción cuatro",
        "digit": "4"
      },
      {
        "phrase": "micro agujas",
        "digit": "5"
      }
    ]
  }
]);
export const NEGATIVES=Object.freeze([
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "The number six is on my receipt"
  },
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "There are oranges in the kitchen"
  },
  {
    "lang": "en",
    "phase": "price",
    "phrase": "Not Dysport, and not Botox either"
  },
  {
    "lang": "en",
    "phase": "service",
    "phrase": "I do not want laser hair removal"
  },
  {
    "lang": "en",
    "phase": "price",
    "phrase": "Option three or option two"
  },
  {
    "lang": "en",
    "phase": "number",
    "phrase": "two zero two five five five zero one zero one"
  },
  {
    "lang": "en",
    "phase": "confirm",
    "phrase": "one please"
  },
  {
    "lang": "en",
    "phase": "price_confirm",
    "phrase": "yes confirm"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "El número seis está en mi recibo"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "Hay naranjas en la cocina"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "No quiero Dysport ni Botox"
  },
  {
    "lang": "es",
    "phase": "service",
    "phrase": "No quiero depilación láser"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "Opción tres u opción dos"
  },
  {
    "lang": "es",
    "phase": "number",
    "phrase": "dos cero dos cinco cinco cinco cero uno cero uno"
  },
  {
    "lang": "es",
    "phase": "confirm",
    "phrase": "uno por favor"
  },
  {
    "lang": "es",
    "phase": "price_confirm",
    "phrase": "sí confirme"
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
    "service": "xeomin",
    "turns": [
      {
        "phrase": "price",
        "digit": "2"
      },
      {
        "phrase": "option three",
        "digit": "3"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "botox",
    "turns": [
      {
        "phrase": "four",
        "digit": "4"
      },
      {
        "phrase": "Botox",
        "digit": "1"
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
    "phase": "price",
    "phrase": "I do not want either Botox or Xeomin"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "No quiero ni Botox ni Xeomin"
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
