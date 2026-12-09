/* Predeclared additional-speaker evaluation, not a human corpus. Known vocabulary,
   new task combinations and negative phrases. Do not tune on these outcomes. */
export const VOICES=Object.freeze({
 en:Object.freeze({name:"en_US-norman-medium",folder:"en/en_US/norman/medium",revision:"e70533d22ac02da609b7427dd1a8bd5349295e98",sha256:"b9739443232a80a59c7d18810dd856899bf16a7964725f5ab81ea49b1351cb71"}),
 es:Object.freeze({name:"es_MX-claude-high",folder:"es/es_MX/claude/high",revision:"bae641dcb5a608cff81ccaf7ff018baaca1a33e1",sha256:"3ef40a71ea63852cd8ab7e6fa7d2ecdcfa67a0b47c9c48e3f10e02ee02083ea0"})
});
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
        "phrase": "treatment prices",
        "digit": "2"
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
    "service": "fillers",
    "turns": [
      {
        "phrase": "what are your prices",
        "digit": "2"
      },
      {
        "phrase": "filler",
        "digit": "4"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "laser",
    "turns": [
      {
        "phrase": "price",
        "digit": "2"
      },
      {
        "phrase": "hair removal",
        "digit": "7"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "iv",
    "turns": [
      {
        "phrase": "pricing",
        "digit": "2"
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
    "service": "botox",
    "turns": [
      {
        "phrase": "schedule a visit",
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
    "kind": "service",
    "service": "prp",
    "turns": [
      {
        "phrase": "book an appointment",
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
    "service": "nad",
    "turns": [
      {
        "phrase": "arrange a visit",
        "digit": "4"
      },
      {
        "phrase": "number nine",
        "digit": "9"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "dysport",
    "turns": [
      {
        "phrase": "request an appointment",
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
        "phrase": "hablar con una persona",
        "digit": "0"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "xeomin",
    "turns": [
      {
        "phrase": "precios de tratamientos",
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
    "kind": "price",
    "service": "fillers",
    "turns": [
      {
        "phrase": "cuánto cuesta",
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
    "service": "prp",
    "turns": [
      {
        "phrase": "precios",
        "digit": "2"
      },
      {
        "phrase": "plasma rico en plaquetas",
        "digit": "6"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "iv",
    "turns": [
      {
        "phrase": "precio",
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
    "service": "botox",
    "turns": [
      {
        "phrase": "quisiera hacer una cita",
        "digit": "4"
      },
      {
        "phrase": "Botox",
        "digit": "1"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "laser",
    "turns": [
      {
        "phrase": "reservar una cita",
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
    "service": "nad",
    "turns": [
      {
        "phrase": "quiero una cita",
        "digit": "4"
      },
      {
        "phrase": "número nueve",
        "digit": "9"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "microneedling",
    "turns": [
      {
        "phrase": "solicitar cita",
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
    "phrase": "My friend has five dogs"
  },
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "The office down the street is closed"
  },
  {
    "lang": "en",
    "phase": "price",
    "phrase": "Anything except Dysport"
  },
  {
    "lang": "en",
    "phase": "service",
    "phrase": "Do not select option three"
  },
  {
    "lang": "en",
    "phase": "price",
    "phrase": "Botox versus Xeomin"
  },
  {
    "lang": "en",
    "phase": "service",
    "phrase": "I am not asking for laser hair removal"
  },
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "Is there a number on this envelope"
  },
  {
    "lang": "en",
    "phase": "number",
    "phrase": "one two three four five"
  },
  {
    "lang": "en",
    "phase": "confirm",
    "phrase": "Confirm this immediately"
  },
  {
    "lang": "en",
    "phase": "price_confirm",
    "phrase": "Yes option one"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "Tengo seis hermanos"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "El horario del tren cambió"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "Cualquier cosa menos Dysport"
  },
  {
    "lang": "es",
    "phase": "service",
    "phrase": "No seleccione la opción tres"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "Botox o Xeomin"
  },
  {
    "lang": "es",
    "phase": "service",
    "phrase": "No estoy pidiendo depilación láser"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "El número está escrito en el sobre"
  },
  {
    "lang": "es",
    "phase": "number",
    "phrase": "uno dos tres cuatro cinco"
  },
  {
    "lang": "es",
    "phase": "confirm",
    "phrase": "Confírmelo de inmediato"
  },
  {
    "lang": "es",
    "phase": "price_confirm",
    "phrase": "Sí opción uno"
  }
]);
