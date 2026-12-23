export default function handler(): Response {
  return Response.json({
    service: "sistema-owlbear-api",
    status: "ok",
    version: "2.4.2",
    timestamp: new Date().toISOString(),
    features: { roomMetadata: true, realtimeBroadcast: true, privateDelivery: false },
  });
}
