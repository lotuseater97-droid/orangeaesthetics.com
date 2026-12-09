/* Frozen v5 short-number task combinations; known command vocabulary, new task mix and noise seeds, not free-language/human acceptance. Development cases separate. */
export const TASKS=Object.freeze([
  {
    "lang": "en",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "three",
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
        "phrase": "six",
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
        "phrase": "five",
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
        "phrase": "zero",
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
        "phrase": "two",
        "digit": "2"
      },
      {
        "phrase": "three",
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
        "phrase": "two",
        "digit": "2"
      },
      {
        "phrase": "two",
        "digit": "2"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "iv",
    "turns": [
      {
        "phrase": "two",
        "digit": "2"
      },
      {
        "phrase": "eight",
        "digit": "8"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "microneedling",
    "turns": [
      {
        "phrase": "two",
        "digit": "2"
      },
      {
        "phrase": "five",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "fillers",
    "turns": [
      {
        "phrase": "four",
        "digit": "4"
      },
      {
        "phrase": "four",
        "digit": "4"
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
        "phrase": "one",
        "digit": "1"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "nad",
    "turns": [
      {
        "phrase": "four",
        "digit": "4"
      },
      {
        "phrase": "nine",
        "digit": "9"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "laser",
    "turns": [
      {
        "phrase": "four",
        "digit": "4"
      },
      {
        "phrase": "seven",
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
        "phrase": "tres",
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
        "phrase": "seis",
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
        "phrase": "cinco",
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
        "phrase": "cero",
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
        "phrase": "dos",
        "digit": "2"
      },
      {
        "phrase": "tres",
        "digit": "3"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "dysport",
    "turns": [
      {
        "phrase": "dos",
        "digit": "2"
      },
      {
        "phrase": "dos",
        "digit": "2"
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
        "phrase": "ocho",
        "digit": "8"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "microneedling",
    "turns": [
      {
        "phrase": "dos",
        "digit": "2"
      },
      {
        "phrase": "cinco",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "fillers",
    "turns": [
      {
        "phrase": "cuatro",
        "digit": "4"
      },
      {
        "phrase": "cuatro",
        "digit": "4"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "botox",
    "turns": [
      {
        "phrase": "cuatro",
        "digit": "4"
      },
      {
        "phrase": "uno",
        "digit": "1"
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
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "laser",
    "turns": [
      {
        "phrase": "cuatro",
        "digit": "4"
      },
      {
        "phrase": "siete",
        "digit": "7"
      }
    ]
  }
]);
export const NEGATIVES=Object.freeze([
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "I bought four apples yesterday"
  },
  {
    "lang": "en",
    "phase": "price",
    "phrase": "Neither seven nor eight is right"
  },
  {
    "lang": "en",
    "phase": "service",
    "phrase": "My train leaves at two"
  },
  {
    "lang": "en",
    "phase": "number",
    "phrase": "Call two zero two five five five zero one zero one"
  },
  {
    "lang": "en",
    "phase": "confirm",
    "phrase": "one please"
  },
  {
    "lang": "en",
    "phase": "price_confirm",
    "phrase": "yes number one"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "Compré cuatro manzanas ayer"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "No quiero ni siete ni ocho"
  },
  {
    "lang": "es",
    "phase": "service",
    "phrase": "Mi tren sale a las dos"
  },
  {
    "lang": "es",
    "phase": "number",
    "phrase": "Llame al dos cero dos cinco cinco cinco cero uno cero uno"
  },
  {
    "lang": "es",
    "phase": "confirm",
    "phrase": "uno por favor"
  },
  {
    "lang": "es",
    "phase": "price_confirm",
    "phrase": "sí número uno"
  }
]);
export const DEV_TASKS=Object.freeze([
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
    "kind": "price",
    "service": "nad",
    "turns": [
      {
        "phrase": "two",
        "digit": "2"
      },
      {
        "phrase": "nine",
        "digit": "9"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "iv",
    "turns": [
      {
        "phrase": "four",
        "digit": "4"
      },
      {
        "phrase": "eight",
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
        "phrase": "horarios",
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
        "phrase": "llámeme",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "nad",
    "turns": [
      {
        "phrase": "dos",
        "digit": "2"
      },
      {
        "phrase": "nueve",
        "digit": "9"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "iv",
    "turns": [
      {
        "phrase": "cuatro",
        "digit": "4"
      },
      {
        "phrase": "ocho",
        "digit": "8"
      }
    ]
  }
]);
export const DEV_NEGATIVES=Object.freeze([
  {
    "lang": "en",
    "phase": "price",
    "phrase": "I bought a pair of shoes"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "Compré zapatos ayer"
  },
  {
    "lang": "en",
    "phase": "confirm",
    "phrase": "option one"
  },
  {
    "lang": "es",
    "phase": "confirm",
    "phrase": "opción uno"
  }
]);
