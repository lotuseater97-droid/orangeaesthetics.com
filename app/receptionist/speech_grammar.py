"""Experimental Vosk grammar: exclude whole phrases with unknown dictionary words."""
import json

PHRASES = {
    "en": [
        "services", "treatments", "pricing", "prices", "how much", "price of", "cost",
        "office hours", "hours", "when are you open", "tell me your hours", "please tell me your hours", "location", "directions",
        "call me", "call me back", "call back", "callback", "request a callback",
        "request an appointment", "appointment", "request", "book appointment",
        "staff", "human", "speak to staff", "operator", "help",
        "membership", "memberships", "cancel appointment", "change appointment",
        "emergency", "chest pain", "cannot breathe", "side effects", "medical advice",
        "repeat", "menu", "yes", "no", "english", "spanish",
        "botox", "dysport", "xeomin", "microneedling", "micro needling", "fillers", "how much is botox", "price of botox", "price of dysport",
        "iv therapy", "intravenous therapy", "laser hair removal", "prp"
    ],
    "es": [
        "servicios", "tratamientos", "precio", "precios", "cuánto cuesta", "costo",
        "horario", "horarios", "cuándo abren", "quiero saber el horario", "ubicación", "dirección",
        "llamada", "devolución de llamada", "llamar", "solicitud de cita", "cita", "solicitud",
        "personal", "persona", "hablar con personal", "ayuda",
        "membresía", "membresías", "cancelar cita", "cambiar cita",
        "emergencia", "dolor de pecho", "no puedo respirar", "efectos secundarios",
        "repetir", "menú", "sí", "no", "inglés", "español",
        "botox", "dysport", "xeomin", "microagujas", "micro agujas", "rellenos",
        "terapia intravenosa", "depilación láser"
    ]
}
def grammar_for(model, lang):
    if lang not in PHRASES:
        raise ValueError("Unsupported language")
    if not callable(getattr(model, "vosk_model_find_word", None)):
        raise RuntimeError("Model dictionary inspection unavailable")
    accepted = []
    missing = set()
    if model.vosk_model_find_word("[unk]") < 0:
        raise ValueError("Unknown-word fallback unavailable")
    for phrase in PHRASES[lang]:
        absent = [word for word in phrase.split() if model.vosk_model_find_word(word) < 0]
        if absent:
            missing.update(absent)
        else:
            accepted.append(phrase)
    if not accepted:
        raise ValueError("Empty grammar")
    return json.dumps(accepted + ["[unk]"], ensure_ascii=False), sorted(missing)
