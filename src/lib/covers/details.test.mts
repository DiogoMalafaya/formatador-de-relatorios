import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { formatLocalDeFormacao, isCoverDetailsComplete, parseCoverDetails, COVER_DETAIL_MAX_LENGTH } from "./details.ts";

describe("parseCoverDetails (DIO-50)", () => {
  test("requires the hospital and the city; tidies whitespace; drops empty optionals", () => {
    const result = parseCoverDetails({ hospital: "  Hospital   Imaginário ", city: "Vila", orientador: "  ", diretor: "Dr. X" });
    assert.deepEqual(result, { ok: true, details: { hospital: "Hospital Imaginário", city: "Vila", diretor: "Dr. X" } });
  });

  test("refuses a missing city, a non-object body and an over-long field", () => {
    assert.equal(parseCoverDetails({ hospital: "H" }).ok, false);
    assert.equal(parseCoverDetails("H").ok, false);
    const long = parseCoverDetails({ hospital: "H", city: "C", orientador: "x".repeat(COVER_DETAIL_MAX_LENGTH + 1) });
    assert.equal(long.ok, false);
    assert.match(long.ok ? "" : long.errorMessagePt, /Orientador\(a\) de formação/);
  });

  test("ignores fields it doesn't know and values that aren't strings", () => {
    const result = parseCoverDetails({ hospital: "H", city: "C", candidateName: 42, admin: true });
    assert.deepEqual(result, { ok: true, details: { hospital: "H", city: "C" } });
  });

  test("completeness and the one-line local de formação", () => {
    assert.equal(isCoverDetailsComplete(undefined), false);
    assert.equal(isCoverDetailsComplete({ hospital: "H", city: " " }), false);
    assert.equal(isCoverDetailsComplete({ hospital: "H", city: "C" }), true);
    assert.equal(formatLocalDeFormacao({ hospital: "Hospital Imaginário", city: "Vila" }), "Hospital Imaginário, Vila");
  });
});

describe("parseCoverDetails: Nº Ordem dos Médicos (DIO-103)", () => {
  test("is optional, tidied, and dropped when blank", () => {
    const required = { hospital: "Hospital Imaginário", city: "Vila" };
    assert.deepEqual(parseCoverDetails(required), { ok: true, details: required });
    assert.deepEqual(parseCoverDetails({ ...required, numeroOrdem: "  " }), { ok: true, details: required });
    assert.deepEqual(parseCoverDetails({ ...required, numeroOrdem: "  12 345 " }), {
      ok: true,
      details: { ...required, numeroOrdem: "12 345" },
    });
  });

  test("is refused past the length limit, naming the field", () => {
    const result = parseCoverDetails({ hospital: "H", city: "C", numeroOrdem: "9".repeat(COVER_DETAIL_MAX_LENGTH + 1) });
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.errorMessagePt, /«Nº Ordem dos Médicos» é demasiado longo/);
  });
});

describe("formatLocalDeFormacao: the city is printed once (DIO-99)", () => {
  test("an institution that already ends with the city keeps it once", () => {
    const hospital = "Unidade Local de Saúde de Vila Inventada — USF Lagoa, Centro de Saúde da Ribeira, Vila Inventada";
    assert.equal(formatLocalDeFormacao({ hospital, city: "Vila Inventada" }), hospital);
    assert.equal(formatLocalDeFormacao({ hospital: "Hospital de Vila Inventada", city: "Vila Inventada" }), "Hospital de Vila Inventada");
  });

  test("ignores case, accents, spacing and trailing punctuation", () => {
    assert.equal(formatLocalDeFormacao({ hospital: "Hospital Imaginário, ÉVORA.", city: "evora" }), "Hospital Imaginário, ÉVORA.");
    assert.equal(formatLocalDeFormacao({ hospital: "Hospital Imaginário —  Vila  Nova", city: "Vila Nova " }), "Hospital Imaginário —  Vila  Nova");
  });

  test("matches whole words only, and only at the end", () => {
    assert.equal(formatLocalDeFormacao({ hospital: "Hospital da Vilareal", city: "Real" }), "Hospital da Vilareal, Real");
    assert.equal(formatLocalDeFormacao({ hospital: "Hospital de Vila, Ala Sul", city: "Vila" }), "Hospital de Vila, Ala Sul, Vila");
    assert.equal(formatLocalDeFormacao({ hospital: "Hospital Imaginário", city: "Vila" }), "Hospital Imaginário, Vila");
  });
});
