import { describe, expect, it } from "vitest";
import {
  base64ByteLength,
  fitWithin,
  ImageUploadError,
  isAcceptedImageType,
  syncPhotoErrorMessage,
  validateImageFile,
} from "./image-upload";

describe("image-upload", () => {
  it("aceita só JPEG, PNG e WebP", () => {
    expect(isAcceptedImageType("image/jpeg")).toBe(true);
    expect(isAcceptedImageType("image/png")).toBe(true);
    expect(isAcceptedImageType("image/webp")).toBe(true);
    expect(isAcceptedImageType("image/gif")).toBe(false);
    expect(isAcceptedImageType("")).toBe(false);
  });

  it("rejeita arquivo com formato inválido com mensagem em PT-BR", () => {
    const file = new File(["x"], "a.gif", { type: "image/gif" });
    expect(() => validateImageFile(file)).toThrow(ImageUploadError);
    expect(() => validateImageFile(file)).toThrow(/JPG, PNG ou WebP/);
  });

  it("mantém proporção e limita a 800px sem ampliar", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1000, 2000)).toEqual({ width: 400, height: 800 });
    expect(fitWithin(300, 200)).toEqual({ width: 300, height: 200 });
  });

  it("calcula bytes do base64 com e sem prefixo data:", () => {
    expect(base64ByteLength("QUJD")).toBe(3);
    expect(base64ByteLength("QUI=")).toBe(2);
    expect(base64ByteLength("data:image/jpeg;base64,QQ==")).toBe(1);
  });

  it("traduz erros do sync de foto do barbeiro", () => {
    expect(syncPhotoErrorMessage({ status: 404 })).toMatch(/Não encontramos foto/);
    expect(syncPhotoErrorMessage({ status: 409 })).toMatch(/Conecte o WhatsApp/);
    expect(syncPhotoErrorMessage({ status: 502 })).toMatch(/não respondeu/);
    expect(syncPhotoErrorMessage({ status: 400 })).toMatch(/telefone/);
  });
});
