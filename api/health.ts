export default function handler(): Response {
  return Response.json({
    service: "sistema-owlbear-api",
    status: "ok",
    version: "2.0.0",
    timestamp: new Date().toISOString(),
    features: { roomMetadata: true, realtimeBroadcast: true, privateDelivery: false },
  });
}
