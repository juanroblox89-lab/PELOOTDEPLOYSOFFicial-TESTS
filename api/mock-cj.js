// api/mock-cj.js
// Vercel Serverless Function that mocks the CJ Dropshipping Developers portal (REST API 2.0)
// Emulates both getAccessToken and createOrderV2 endpoints for custom sandbox testing.

export default async function handler(req, res) {
  // Configurar CORS
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, CJ-Access-Token'
  );

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ code: 405, result: false, message: 'Method Not Allowed' });
  }

  const { action } = req.query;

  try {
    // ==========================================
    // ACTION 1: getAccessToken
    // ==========================================
    if (action === 'getAccessToken') {
      const { apiKey } = req.body;
      console.log('[Mock CJ Auth] 🔑 Requesting Access Token with API Key:', apiKey);

      if (!apiKey || String(apiKey).trim() === '') {
        return res.status(400).json({
          code: 400,
          result: false,
          message: 'Failed to authenticate: apiKey is mandatory in request body.'
        });
      }

      // We accept any test API key for local testing sandbox
      const expiryDate = new Date();
      expiryDate.setDate(expiryDate.getDate() + 180); // 180 days official expiry

      return res.status(200).json({
        code: 200,
        result: true,
        message: 'Success',
        data: {
          accessToken: 'cj_access_token_mock_123456',
          refreshToken: 'cj_refresh_token_mock_654321',
          accessTokenExpiryDate: expiryDate.toISOString()
        }
      });
    }

    // ==========================================
    // ACTION 2: createOrder
    // ==========================================
    if (action === 'createOrder') {
      // 1. Verify Access Token Header
      const cjToken = req.headers['cj-access-token'];
      console.log('[Mock CJ Order] 📥 CJ-Access-Token Header received:', cjToken);

      if (!cjToken || cjToken !== 'cj_access_token_mock_123456') {
        return res.status(401).json({
          code: 401,
          result: false,
          message: 'Unauthorized. Invalid or missing CJ-Access-Token in request headers.'
        });
      }

      const body = req.body;
      console.log('[Mock CJ Order] 📦 Received payload:', JSON.stringify(body, null, 2));

      // 2. Validate Order Fields
      if (!body.orderNumber) {
        return res.status(400).json({ code: 400, result: false, message: 'Missing orderNumber' });
      }

      const requiredFields = [
        'shippingCustomerName',
        'shippingAddress',
        'shippingCity',
        'shippingCountryCode',
        'shippingPhone',
        'payType',
        'products'
      ];

      for (const field of requiredFields) {
        if (body[field] === undefined || body[field] === '') {
          return res.status(400).json({
            code: 400,
            result: false,
            message: `Missing required body field: ${field}`
          });
        }
      }

      // Phone validation (minimum 6 digits)
      const cleanPhone = String(body.shippingPhone).replace(/[^\d]/g, '');
      if (cleanPhone.length < 6) {
        return res.status(400).json({
          code: 400,
          result: false,
          message: `Phone validation failed: '${body.shippingPhone}' is too short (must be at least 6 digits)`
        });
      }

      // Country Code Validation (ISO 2 letters)
      if (String(body.shippingCountryCode).length !== 2) {
        return res.status(400).json({
          code: 400,
          result: false,
          message: `shippingCountryCode must be a 2-letter ISO code (e.g. CO, MX, CL), got: '${body.shippingCountryCode}'`
        });
      }

      // PayType Validation
      if (!['1', '2', '3'].includes(String(body.payType))) {
        return res.status(400).json({
          code: 400,
          result: false,
          message: `Invalid payType '${body.payType}': must be '1' (page pay), '2' (balance), or '3' (create only)`
        });
      }

      // Products Array Validation
      const products = body.products;
      if (!Array.isArray(products) || products.length === 0) {
        return res.status(400).json({
          code: 400,
          result: false,
          message: 'products list must be a non-empty array'
        });
      }

      for (let i = 0; i < products.length; i++) {
        const item = products[i];
        if (!item.sku || String(item.sku).trim() === '') {
          return res.status(400).json({
            code: 400,
            result: false,
            message: `Item at index ${i} is missing the official cjSku ('sku')`
          });
        }
        if (!item.quantity || Number(item.quantity) <= 0) {
          return res.status(400).json({
            code: 400,
            result: false,
            message: `Item at index ${i} must have a valid quantity (> 0)`
          });
        }
      }

      // 3. Successful mock response
      const cjOrderId = `CJ_${Math.floor(100000000 + Math.random() * 900000000)}`;
      console.log(`[Mock CJ Order] ✅ Created CJ Order: ${cjOrderId} for orderNumber: ${body.orderNumber}`);

      return res.status(200).json({
        code: 200,
        result: true,
        message: 'Order created successfully in CJ Dropshipping sandbox.',
        data: {
          cjOrderId: cjOrderId,
          orderNumber: body.orderNumber
        }
      });
    }

    // Default action not matched
    return res.status(400).json({
      code: 400,
      result: false,
      message: `Invalid action '${action || ''}'. Actions allowed are: getAccessToken, createOrder.`
    });

  } catch (err) {
    console.error('[Mock CJ Exception]', err);
    return res.status(500).json({
      code: 500,
      result: false,
      message: 'Internal Server Error: ' + err.message
    });
  }
}
