// Retired legacy selection-only helper. Selection IDs and a boolean review flag
// cannot establish exact formulation, current evidence or patient-specific checks.
// Kept for compatibility with historical callers; NEVER an ordering authorization.
export function evaluateIvSelection() {
 return {allowed:false,status:"blocked",reasons:["Legacy selection-only checks cannot authorize IV orders. Exact same-bag/same-line formulation and independent clinical review are required."]};
}
