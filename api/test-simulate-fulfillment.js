// api/test-simulate-fulfillment.js
// Developer Sandbox Endpoint to trace and test PeLoot stock transaction and CJ Dropshipping API fulfillment end-to-end
// Trigger by visiting: http://localhost:3000/api/test-simulate-fulfillment?orderId=YOUR_ORDER_ID

import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

let db;

try {
  if (getApps().length === 0) {
    const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (serviceAccountJson) {
      const serviceAccount = JSON.parse(serviceAccountJson);
      initializeApp({
        credential: cert(serviceAccount)
      });
    } else {
      initializeApp();
    }
  }
  db = getFirestore();
} catch (e) {
  console.error('[Simulator Error] Firebase Admin init failed:', e);
}

// Map Country to ISO Code
const COUNTRY_ISO_MAP = {
  "Colombia": "CO",
  "México": "MX",
  "España": "ES",
  "Chile": "CL",
  "Argentina": "AR",
  "Perú": "PE",
  "El Salvador": "SV",
  "Guatemala": "GT",
  "Costa Rica": "CR",
  "Honduras": "HN",
  "Nicaragua": "NI",
  "Ecuador": "EC",
  "Bolivia": "BO",
  "Paraguay": "PY",
  "Uruguay": "UY",
  "Venezuela": "VE",
  "Rep. Dominicana": "DO",
  "USA": "US"
};

// Auto-Sanable Token Retriever for CJ Dropshipping Sandbox
async function getCJAccessToken(dbInstance, host) {
  const credsRef = dbInstance.collection('settings').doc('cj_credentials');
  
  try {
    const credsSnap = await credsRef.get();
    if (credsSnap.exists) {
      const data = credsSnap.data();
      const now = new Date();
      const expiry = data.accessTokenExpiryDate ? new Date(data.accessTokenExpiryDate) : null;
      
      // Cache hits if valid for more than 24 hours
      if (data.accessToken && expiry && (expiry.getTime() - now.getTime()) > 24 * 60 * 60 * 1000) {
        return { token: data.accessToken, cached: true };
      }
    }
  } catch (e) {
    console.warn('[CJ Auth Cache miss] ', e.message);
  }

  const protocol = host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https';
  const authUrl = process.env.CJ_API_URL 
    ? `${process.env.CJ_API_URL}/authentication/getAccessToken`
    : `${protocol}://${host}/api/mock-cj?action=getAccessToken`;

  const apiKey = process.env.CJ_API_KEY || 'test_cj_key_2026';

  const response = await fetch(authUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey })
  });

  if (!response.ok) {
    throw new Error(`CJ Auth responded with ${response.status}: ${await response.text()}`);
  }

  const resJson = await response.json();
  if (!resJson.result || !resJson.data || !resJson.data.accessToken) {
    throw new Error(resJson.message || 'Token not returned');
  }

  const { accessToken, accessTokenExpiryDate } = resJson.data;

  // Persist
  await credsRef.set({
    accessToken,
    accessTokenExpiryDate,
    updatedAt: new Date()
  });

  return { token: accessToken, cached: false };
}

async function fulfillOrderWithCJ(orderId, orderData, dbInstance, host) {
  const protocol = host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https';
  const orderUrl = process.env.CJ_API_URL
    ? `${process.env.CJ_API_URL}/shopping/order/createOrderV2`
    : `${protocol}://${host}/api/mock-cj?action=createOrder`;

  // Get self-healing token
  const tokenData = await getCJAccessToken(dbInstance, host);
  
  const countryName = orderData.country || 'Colombia';
  const countryCode = COUNTRY_ISO_MAP[countryName] || 'CO';

  const payload = {
    orderNumber: orderId,
    shippingCustomerName: orderData.fullName,
    shippingAddress: orderData.address,
    shippingCity: orderData.city,
    shippingProvince: orderData.department || '',
    shippingCountryCode: countryCode,
    shippingZip: orderData.zip || '',
    shippingPhone: orderData.phone,
    payType: "3", // Create only
    products: (orderData.items || []).map(item => {
      const mockSku = `CJ-${item.id.toUpperCase().replace(/[^A-Z0-9-]/g, '')}`;
      return {
        sku: item.cjSku || mockSku,
        quantity: item.qty || 1,
        storeLineItemId: item.id
      };
    })
  };

  const response = await fetch(orderUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'CJ-Access-Token': tokenData.token
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`CJ API responded with ${response.status}: ${await response.text()}`);
  }

  const resJson = await response.json();
  if (!resJson.result) {
    throw new Error(resJson.message || 'CJ API failure result');
  }

  return { data: resJson.data, tokenCached: tokenData.cached };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { orderId } = req.query;

  if (!orderId) {
    return res.status(400).json({
      success: false,
      error: 'Missing orderId query parameter. Use: ?orderId=YOUR_ORDER_ID'
    });
  }

  if (!db) {
    return res.status(500).json({ success: false, error: 'Firestore Admin not initialized' });
  }

  const traceLog = [];
  traceLog.push(`[1/5] 🔍 Starting simulation for order: ${orderId}`);

  try {
    const orderRef = db.collection('orders').doc(orderId);
    
    const orderSnap = await orderRef.get();
    if (!orderSnap.exists) {
      return res.status(404).json({ success: false, error: `Order document '${orderId}' not found.` });
    }
    
    const initialOrderData = orderSnap.data();
    traceLog.push(`[2/5] Initial Order Status: '${initialOrderData.status}'. Items Count: ${initialOrderData.items?.length || 0}`);

    // --- STEP 1: Execute transaction to deduct stock ---
    traceLog.push('[3/5] ⚡ Running atomic Firestore transaction for stock check and deduction...');
    
    const txResult = await db.runTransaction(async (transaction) => {
      const oSnap = await transaction.get(orderRef);
      const oData = oSnap.data();

      if (oData.status === 'confirmed' || oData.status === 'shipped') {
        return { alreadyProcessed: true, oData };
      }

      const items = oData.items || [];
      let stockReviewRequired = false;
      const productUpdates = [];
      const stockTraces = [];

      for (const item of items) {
        if (!item.id) continue;
        const productRef = db.collection('products').doc(item.id);
        const productSnap = await transaction.get(productRef);

        let currentStock = 100;
        let exists = false;

        if (productSnap.exists) {
          const productData = productSnap.data();
          exists = true;
          currentStock = typeof productData.stock === 'number' ? productData.stock : 100;
        }

        const reqQty = typeof item.qty === 'number' ? item.qty : 1;
        stockTraces.push({
          itemId: item.id,
          itemName: item.name,
          exists,
          currentStock,
          requested: reqQty
        });

        if (currentStock < reqQty) {
          stockReviewRequired = true;
        } else {
          productUpdates.push({ ref: productRef, newStock: currentStock - reqQty });
        }
      }

      if (!stockReviewRequired) {
        for (const update of productUpdates) {
          transaction.update(update.ref, { stock: update.newStock });
        }
      }

      const updatePayload = {
        status: 'confirmed',
        paymentId: `sim_mp_pay_${Date.now()}`,
        updatedAt: new Date()
      };

      if (stockReviewRequired) {
        updatePayload.stock_review_required = true;
      }

      transaction.update(orderRef, updatePayload);

      return {
        alreadyProcessed: false,
        oData: { ...oData, ...updatePayload },
        stockReviewRequired,
        stockTraces
      };
    });

    traceLog.push(`[Tx Detail] Transaction committed. Already processed previously? ${txResult.alreadyProcessed}`);
    if (!txResult.alreadyProcessed) {
      traceLog.push(`[Tx Detail] Stock Traces:\n${JSON.stringify(txResult.stockTraces, null, 2)}`);
      traceLog.push(`[Tx Detail] Stock review required (insufficient)? ${txResult.stockReviewRequired}`);
    }

    // --- STEP 2: CJ Dropshipping Fulfillment Simulation ---
    let cjResult = null;
    if (!txResult.alreadyProcessed) {
      if (!txResult.stockReviewRequired) {
        traceLog.push('[4/5] ✈️ Dispatching payload to CJ Dropshipping REST API (mock)...');
        const host = req.headers.host || 'localhost:3000';
        
        try {
          const fulfillRes = await fulfillOrderWithCJ(orderId, txResult.oData, db, host);
          cjResult = fulfillRes.data;
          
          traceLog.push(`[Fulfillment Success] CJ Access Token cached? ${fulfillRes.tokenCached ? 'Yes ✅' : 'No (Refreshed) 🔑'}`);
          traceLog.push(`[Fulfillment Success] Created CJ Order ID: ${cjResult.cjOrderId}`);

          // In production real tracking number arrives 12-36 hours later.
          // For local visual tracking.html testing, we inject a mock tracking instantly:
          const randomDigits = Math.floor(100000000 + Math.random() * 900000000);
          const mockTrackingNumber = `CJ${randomDigits}CN`;
          traceLog.push(`[Sandbox tracking] Injecting test tracking number: ${mockTrackingNumber}`);

          // Update order status to shipped in Firestore
          await orderRef.update({
            status: 'shipped',
            fulfillmentStatus: 'shipped',
            cjOrderId: cjResult.cjOrderId,
            trackingNumber: mockTrackingNumber,
            trackingUrl: `https://www.17track.net/txt?nums=${mockTrackingNumber}`,
            shippingCompany: 'CJ Packet',
            updatedAt: new Date()
          });
          traceLog.push('[5/5] ✅ Firestore order successfully updated with tracking metadata!');
        } catch (cjError) {
          traceLog.push(`[Fulfillment Failure] CJ REST API Error: ${cjError.message}`);
          await orderRef.update({
            fulfillment_error: true,
            fulfillment_error_message: cjError.message,
            updatedAt: new Date()
          });
        }
      } else {
        traceLog.push('[4/5] ⚠️ Auto-fulfillment skipped because order requires stock review.');
      }
    } else {
      traceLog.push('[4/5] order already processed previously. Skipping CJ API.');
    }

    // Retrieve final state
    const finalOrderSnap = await orderRef.get();
    const finalOrder = finalOrderSnap.data();

    return res.status(200).json({
      success: true,
      trace: traceLog,
      transactionResult: {
        alreadyProcessed: txResult.alreadyProcessed,
        stockReviewRequired: txResult.stockReviewRequired,
        stockTraces: txResult.stockTraces
      },
      cjResponse: cjResult,
      finalOrderState: {
        id: orderId,
        status: finalOrder.status,
        stock_review_required: finalOrder.stock_review_required || false,
        cjOrderId: finalOrder.cjOrderId || null,
        trackingNumber: finalOrder.trackingNumber || null,
        trackingUrl: finalOrder.trackingUrl || null,
        shippingCompany: finalOrder.shippingCompany || null,
        fulfillment_error: finalOrder.fulfillment_error || false,
        fulfillment_error_message: finalOrder.fulfillment_error_message || null
      }
    });

  } catch (error) {
    console.error('[Simulator Exception]', error);
    return res.status(500).json({
      success: false,
      error: error.message,
      trace: traceLog
    });
  }
}
