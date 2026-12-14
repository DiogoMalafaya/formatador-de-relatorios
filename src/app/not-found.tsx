import type { Metadata } from "next";
import LegalPageLayout from "@/components/LegalPageLayout";

export const metadata: Metadata = { title: "Página não encontrada — Formatador de Relatórios" };

/** Portuguese 404 (DIO-82): reuses the legal-page shell, which carries the "Voltar ao início" link. */
export default function NotFound() {
  return (
    <LegalPageLayout title="Página não encontrada">
      <p>A página que procuras não existe ou foi movida. Verifica o endereço ou volta ao início.</p>
    </LegalPageLayout>
  );
}
