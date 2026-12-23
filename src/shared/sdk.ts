/**
 * Chamada ao SDK com novas tentativas.
 *
 * O SDK conversa com o app hospedador por mensagens e cada uma tem 5 s de
 * timeout. Logo depois de abrir a extensão (ou com muitas janelas abertas) a
 * resposta pode demorar mais que isso e a chamada rejeita com algo como
 * "Message OBR_PLAYER_GET_ROLE took longer than 5000ms to get a result".
 * Uma falha isolada não significa que o Owlbear está fora do ar: quase sempre
 * a tentativa seguinte responde. Aqui repetimos com um intervalo curto.
 */
export async function retry<T>(
  run: () => Promise<T>,
  attempts = 4,
  delayMs = 400,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) await new Promise((resolve) => window.setTimeout(resolve, delayMs));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
