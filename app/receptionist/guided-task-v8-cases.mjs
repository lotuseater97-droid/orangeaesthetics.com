/* v8 synthetic task combinations, fixed before evaluation. Known exact vocabulary, not new human voices. */
export const TASKS=Object.freeze([
  {
    "lang": "en",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "when do you close",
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
        "phrase": "membership plans",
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
        "phrase": "please call me",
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
        "phrase": "speak to staff",
        "digit": "0"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "nad",
    "turns": [
      {
        "phrase": "number two",
        "digit": "2"
      },
      {
        "phrase": "NAD plus",
        "digit": "9"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "prp",
    "turns": [
      {
        "phrase": "how much",
        "digit": "2"
      },
      {
        "phrase": "option six",
        "digit": "6"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "botox",
    "turns": [
      {
        "phrase": "cost",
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
    "service": "dysport",
    "turns": [
      {
        "phrase": "i would like to arrange a visit",
        "digit": "4"
      },
      {
        "phrase": "number two",
        "digit": "2"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "microneedling",
    "turns": [
      {
        "phrase": "make an appointment",
        "digit": "4"
      },
      {
        "phrase": "microneedling",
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
        "phrase": "request a visit",
        "digit": "4"
      },
      {
        "phrase": "option eight",
        "digit": "8"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "a qué hora cierran hoy",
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
        "phrase": "membresía",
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
        "phrase": "llámeme",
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
        "phrase": "recepcionista",
        "digit": "0"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "nad",
    "turns": [
      {
        "phrase": "opción dos",
        "digit": "2"
      },
      {
        "phrase": "NAD plus",
        "digit": "9"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "botox",
    "turns": [
      {
        "phrase": "costo",
        "digit": "2"
      },
      {
        "phrase": "Botox",
        "digit": "1"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "laser",
    "turns": [
      {
        "phrase": "precio",
        "digit": "2"
      },
      {
        "phrase": "número siete",
        "digit": "7"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "dysport",
    "turns": [
      {
        "phrase": "solicitar cita",
        "digit": "4"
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
    "service": "microneedling",
    "turns": [
      {
        "phrase": "hacer una cita",
        "digit": "4"
      },
      {
        "phrase": "microagujas",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "prp",
    "turns": [
      {
        "phrase": "pedir cita",
        "digit": "4"
      },
      {
        "phrase": "opción seis",
        "digit": "6"
      }
    ]
  }
]);
export const NEGATIVES=Object.freeze([
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "I have a question about the number on my receipt"
  },
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "The television is on in the waiting room"
  },
  {
    "lang": "en",
    "phase": "price",
    "phrase": "I do not want Botox"
  },
  {
    "lang": "en",
    "phase": "service",
    "phrase": "Not Xeomin, I am still deciding"
  },
  {
    "lang": "en",
    "phase": "price",
    "phrase": "Both option one and option two"
  },
  {
    "lang": "en",
    "phase": "service",
    "phrase": "The word laser is on a poster"
  },
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "I cannot choose between four and five"
  },
  {
    "lang": "en",
    "phase": "number",
    "phrase": "two zero two five five five zero one zero one"
  },
  {
    "lang": "en",
    "phase": "confirm",
    "phrase": "yes please submit"
  },
  {
    "lang": "en",
    "phase": "price_confirm",
    "phrase": "option one"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "Quiero saber el número de mi autobús"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "La televisión está encendida"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "No quiero Botox"
  },
  {
    "lang": "es",
    "phase": "service",
    "phrase": "No quiero Xeomin todavía"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "Opción uno y opción dos"
  },
  {
    "lang": "es",
    "phase": "service",
    "phrase": "La palabra láser está en un cartel"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "No puedo elegir entre cuatro y cinco"
  },
  {
    "lang": "es",
    "phase": "number",
    "phrase": "dos cero dos cinco cinco cinco cero uno cero uno"
  },
  {
    "lang": "es",
    "phase": "confirm",
    "phrase": "sí envíelo por favor"
  },
  {
    "lang": "es",
    "phase": "price_confirm",
    "phrase": "opción uno"
  }
]);
export const DEV_TASKS=Object.freeze([
  {
    "lang": "en",
    "kind": "service",
    "service": "xeomin",
    "turns": [
      {
        "phrase": "request a visit",
        "digit": "4"
      },
      {
        "phrase": "Xeomin",
        "digit": "3"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "dysport",
    "turns": [
      {
        "phrase": "what are your prices",
        "digit": "2"
      },
      {
        "phrase": "Dysport",
        "digit": "2"
      }
    ]
  },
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
        "phrase": "solicitar cita",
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
    "kind": "service",
    "service": "iv",
    "turns": [
      {
        "phrase": "solicitud de cita",
        "digit": "4"
      },
      {
        "phrase": "terapia intravenosa",
        "digit": "8"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "xeomin",
    "turns": [
      {
        "phrase": "dos",
        "digit": "2"
      },
      {
        "phrase": "Xeomin",
        "digit": "3"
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
  }
]);
export const DEV_NEGATIVES=Object.freeze([
  {
    "lang": "en",
    "phase": "price",
    "phrase": "I do not want Botox or Xeomin"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "No quiero ni Botox ni Xeomin"
  },
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "I have four books"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "Tengo cuatro libros"
  },
  {
    "lang": "en",
    "phase": "confirm",
    "phrase": "one"
  },
  {
    "lang": "es",
    "phase": "number",
    "phrase": "cinco cinco cinco"
  }
]);
