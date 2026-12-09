/* Frozen guided task v4. Prompted choices deliberately use known menu vocabulary, not novel free-language accuracy. Negative phrases are separate. */
export const TASKS=Object.freeze([
  {
    "lang": "en",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "number three",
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
        "phrase": "option six",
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
        "phrase": "number five",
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
        "phrase": "option zero",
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
        "phrase": "number two",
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
    "service": "dysport",
    "turns": [
      {
        "phrase": "two",
        "digit": "2"
      },
      {
        "phrase": "option two",
        "digit": "2"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "price",
    "service": "botox",
    "turns": [
      {
        "phrase": "option two",
        "digit": "2"
      },
      {
        "phrase": "number one",
        "digit": "1"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "microneedling",
    "turns": [
      {
        "phrase": "number four",
        "digit": "4"
      },
      {
        "phrase": "number five",
        "digit": "5"
      }
    ]
  },
  {
    "lang": "en",
    "kind": "service",
    "service": "prp",
    "turns": [
      {
        "phrase": "four",
        "digit": "4"
      },
      {
        "phrase": "option six",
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
        "phrase": "option four",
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
    "service": "laser",
    "turns": [
      {
        "phrase": "make an appointment",
        "digit": "4"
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
    "service": "fillers",
    "turns": [
      {
        "phrase": "pricing",
        "digit": "2"
      },
      {
        "phrase": "dermal fillers",
        "digit": "4"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "hours",
    "service": null,
    "turns": [
      {
        "phrase": "número tres",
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
        "phrase": "opción seis",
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
        "phrase": "número cinco",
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
        "phrase": "opción cero",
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
        "phrase": "número dos",
        "digit": "2"
      },
      {
        "phrase": "número tres",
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
        "phrase": "opción dos",
        "digit": "2"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "botox",
    "turns": [
      {
        "phrase": "opción dos",
        "digit": "2"
      },
      {
        "phrase": "número uno",
        "digit": "1"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "microneedling",
    "turns": [
      {
        "phrase": "número cuatro",
        "digit": "4"
      },
      {
        "phrase": "número cinco",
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
        "phrase": "cuatro",
        "digit": "4"
      },
      {
        "phrase": "opción seis",
        "digit": "6"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "service",
    "service": "nad",
    "turns": [
      {
        "phrase": "opción cuatro",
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
    "service": "laser",
    "turns": [
      {
        "phrase": "hacer una cita",
        "digit": "4"
      },
      {
        "phrase": "depilación láser",
        "digit": "7"
      }
    ]
  },
  {
    "lang": "es",
    "kind": "price",
    "service": "fillers",
    "turns": [
      {
        "phrase": "precios",
        "digit": "2"
      },
      {
        "phrase": "rellenos dérmicos",
        "digit": "4"
      }
    ]
  }
]);
export const NEGATIVES=Object.freeze([
  {
    "lang": "en",
    "phase": "menu",
    "phrase": "My brother has three bicycles"
  },
  {
    "lang": "en",
    "phase": "price",
    "phrase": "I cannot choose one or two"
  },
  {
    "lang": "en",
    "phase": "service",
    "phrase": "The bus arrives at six"
  },
  {
    "lang": "en",
    "phase": "number",
    "phrase": "two zero two five five five zero one zero one"
  },
  {
    "lang": "en",
    "phase": "confirm",
    "phrase": "number one"
  },
  {
    "lang": "en",
    "phase": "price_confirm",
    "phrase": "option one"
  },
  {
    "lang": "es",
    "phase": "menu",
    "phrase": "Mi hermana compró tres bicicletas"
  },
  {
    "lang": "es",
    "phase": "price",
    "phrase": "No sé si elegir uno o dos"
  },
  {
    "lang": "es",
    "phase": "service",
    "phrase": "El autobús llega a las seis"
  },
  {
    "lang": "es",
    "phase": "number",
    "phrase": "dos cero dos cinco cinco cinco cero uno cero uno"
  },
  {
    "lang": "es",
    "phase": "confirm",
    "phrase": "número uno"
  },
  {
    "lang": "es",
    "phase": "price_confirm",
    "phrase": "opción uno"
  }
]);
export const utterances=()=>[...TASKS.flatMap(t=>t.turns.map(x=>({lang:t.lang,phrase:x.phrase}))),...NEGATIVES.map(({lang,phrase})=>({lang,phrase}))];
