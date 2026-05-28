// api/mock-sourcinbox.js
// Vercel Serverless Function that mocks the SourcinBox API order fulfillment endpoint
// Useful for end-to-end sandbox testing of PeLoot automatic dropshipping integrations

export default async function handler(req, res) {
  // CORS configuration
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization'
  );

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  try {
    // 1. Verify Authorization Token
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer test_sbx_key_2026')) {
      console.warn('[Mock SourcinBox] ❌ Unauthorized request received. Header:', authHeader);
      return res.status(401).json({
        success: false,
        error: 'Unauthorized. Invalid or missing SourcinBox API Token (e.g. Bearer test_sbx_key_2026)'
      });
    }

    const order = req.body;
    console.log('[Mock SourcinBox] 📥 Received fulfillment payload:', JSON.stringify(order, null, 2));

    // 2. Validate Order Identifiers
    if (!order.orderId) {
      return res.status(400).json({ success: false, error: 'Missing mandatory field: orderId' });
    }

    // 3. Validate Shipping Address
    const addr = order.shippingAddress;
    if (!addr) {
      return res.status(400).json({ success: false, error: 'Missing shippingAddress object' });
    }

    const requiredAddressFields = ['fullName', 'address', 'city', 'country', 'phone'];
    for (const field of requiredAddressFields) {
      if (!addr[field] || String(addr[field]).trim() === '') {
        return res.status(400).json({
          success: false,
          error: `Missing shippingAddress required field: ${field}`
        });
      }
    }

    // International validation: Phone must be at least 6 digits
    const cleanPhone = String(addr.phone).replace(/[^\d]/g, '');
    if (cleanPhone.length < 6) {
      return res.status(400).json({
        success: false,
        error: `Phone validation failed: '${addr.phone}' is too short (must be at least 6 digits)`
      });
    }

    // Country must be 2-letter code ISO code
    if (!addr.countryCode || addr.countryCode.length !== 2) {
      return res.status(400).json({
        success: false,
        error: `Invalid countryCode: '${addr.countryCode || ''}' must be an ISO-3166 2-letter code (e.g., CO, MX, CL)`
      });
    }

    // 4. Validate Items & SKUs
    const items = order.items;
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, error: 'Order items array cannot be empty' });
    }

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item.sku || String(item.sku).trim() === '') {
        return res.status(400).json({
          success: false,
          error: `Item index ${i} ('${item.name || 'Unnamed'}') is missing the required SourcinBox supplier 'sku'`
        });
      }
      if (!item.qty || Number(item.qty) <= 0) {
        return res.status(400).json({
          success: false,
          error: `Item index ${i} ('${item.name || 'Unnamed'}') must have a valid quantity (> 0)`
        });
      }
    }

    // 5. Build Successful Response with mock details
    // Realistic tracking numbers from China (eg: LP123456789CN)
    const randomDigits = Math.floor(100000000 + Math.random() * 900000000);
    const trackingNumber = `LP${randomDigits}CN`;
    const sourcinBoxOrderId = `SBX_${Math.floor(100000 + Math.random() * 900000)}`;

    console.log(`[Mock SourcinBox] ✅ Fulfillment succeeded. Tracking generated: ${trackingNumber}`);

    return res.status(200).json({
      success: true,
      message: 'Order successfully received for fulfillment by SourcinBox China Operations.',
      sourcinBoxOrderId: sourcinBoxOrderId,
      trackingNumber: trackingNumber,
      trackingUrl: `https://www.17track.net/txt?nums=${trackingNumber}`,
      shippingCompany: 'SourcinBox Express'
    });

  } catch (err) {
    console.error('[Mock SourcinBox Exception] Error processing mock request:', err);
    return res.status(500).json({ success: false, error: 'Internal Server Error: ' + err.message });
  }
}
