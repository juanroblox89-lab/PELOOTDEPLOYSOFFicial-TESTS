// scratch/test-webhook-flow.js
// 🧸 PeLoot Sandbox — Local Stock Transaction & Dropshipping Verification Script
//
// How to run:
// 1. Start your local development server (e.g. using vercel dev, server.ps1, or equivalent).
//    Make sure the server is listening on http://localhost:3000 (or adjust the URL below).
// 2. Open a terminal inside the project root directory.
// 3. Run: node ./scratch/test-webhook-flow.js [YOUR_TEST_ORDER_ID]

const http = require('http');

// Target port for the server
const PORT = process.env.PORT || 3000;
const HOST = 'localhost';

const orderId = process.argv[2];

if (!orderId) {
  console.log(`
\x1b[33m⚠️  Falta el ID del pedido para la prueba.\x1b[0m
Uso correcto:
  \x1b[1mnode ./scratch/test-webhook-flow.js [ORDER_ID]\x1b[0m

Ejemplo:
  \x1b[32mnode ./scratch/test-webhook-flow.js test_order_12345\x1b[0m
`);
  process.exit(1);
}

console.log(`\x1b[36m🧸 Iniciando simulación de flujo para el Pedido: ${orderId}\x1b[0m`);
console.log(`📡 Conectándose al servidor de desarrollo local en http://${HOST}:${PORT}...\n`);

// 1. Call the Developer Simulator Endpoint
const options = {
  hostname: HOST,
  port: PORT,
  path: `/api/test-simulate-fulfillment?orderId=${encodeURIComponent(orderId)}`,
  method: 'GET',
  headers: {
    'Content-Type': 'application/json'
  }
};

const req = http.request(options, (res) => {
  let rawData = '';
  
  res.on('data', (chunk) => { rawData += chunk; });
  
  res.on('end', () => {
    try {
      const data = JSON.parse(rawData);
      
      if (res.statusCode !== 200) {
        console.error(`\x1b[31m❌ Error del Servidor (Status ${res.statusCode}):\x1b[0m`, data.error || data);
        process.exit(1);
      }

      console.log('\x1b[32m✅ --- FLUJO DE PRUEBAS COMPLETADO --- \x1b[0m\n');
      
      console.log('\x1b[35m📊 TRAZA DEL PROCESO EN EL BACKEND:\x1b[0m');
      if (data.trace && Array.isArray(data.trace)) {
        data.trace.forEach(step => console.log(`  ${step}`));
      }

      console.log('\n\x1b[35m🔄 ESTADO DE LA TRANSACCIÓN (STOCK):\x1b[0m');
      const tx = data.transactionResult;
      console.log(`  ¿Ya procesado previamente?: ${tx.alreadyProcessed ? 'Sí ⚠️' : 'No (Procesamiento nuevo) ✅'}`);
      
      if (!tx.alreadyProcessed && tx.stockTraces) {
        console.log('  Análisis de Inventario:');
        tx.stockTraces.forEach(trace => {
          const statusIcon = trace.currentStock >= trace.requested ? '✅' : '🚨';
          console.log(`    - [${statusIcon}] Producto: ${trace.itemName} (${trace.itemId})`);
          console.log(`      Stock inicial: ${trace.currentStock} | Requerido: ${trace.requested}`);
        });
        console.log(`  ¿Falta de stock detectada?: ${tx.stockReviewRequired ? 'SÍ 🚨 (Revisión manual requerida)' : 'NO ✅'}`);
      }

      console.log('\n\x1b[35m🇨🇳 RESPUESTA MOCK CJ DROPSHIPPING Fulfillment:\x1b[0m');
      if (data.cjResponse) {
        console.log('  ¿Éxito?: SÍ ✅');
        console.log(`  ID Pedido CJ: ${data.cjResponse.cjOrderId}`);
        console.log(`  Compañía Transportadora: ${data.finalOrderState.shippingCompany}`);
        console.log(`  Número de Guía (Tracking): \x1b[1m${data.finalOrderState.trackingNumber}\x1b[0m`);
        console.log(`  URL de Rastreo: ${data.finalOrderState.trackingUrl}`);
      } else {
        console.log('  No se ejecutó el fulfillment (pedido ya procesado anteriormente o requiere revisión de stock).');
      }

      console.log('\n\x1b[35m💾 ESTADO FINAL DEL PEDIDO EN FIRESTORE:\x1b[0m');
      const final = data.finalOrderState;
      console.log(`  Status Principal: \x1b[1m'${final.status}'\x1b[0m`);
      console.log(`  ¿Requiere revisión de stock?: ${final.stock_review_required ? 'SÍ (Bloqueado para revisión humana) ⚠️' : 'NO ✅'}`);
      console.log(`  Número de Guía Guardado: ${final.trackingNumber || 'Ninguno'}`);
      console.log(`  Error de Fulfillment registrado: ${final.fulfillment_error ? `SÍ: '${final.fulfillment_error_message}' ❌` : 'Ninguno ✅'}`);
      
      console.log('\n\x1b[36m🧸 ¡Todo listo! Abre tracking.html?id=' + orderId + ' para verlo visualmente en la tienda.\x1b[0m');

    } catch (e) {
      console.error('\x1b[31m❌ Error parseando la respuesta del servidor:\x1b[0m', e.message);
      console.log('Respuesta bruta recibida:', rawData);
    }
  });
});

req.on('error', (e) => {
  console.error(`\x1b[31m❌ Error de conexión al servidor local:\x1b[0m ${e.message}`);
  console.log(`  Asegúrate de que tu servidor de desarrollo esté corriendo en el puerto ${PORT} y vuelve a intentarlo.`);
});

req.end();
