export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Tomato Live API',
    version: '1.0.0',
    description:
      'Real-Time Food Order Dispatch and Rider Tracking System. Modular monolith with independent BullMQ background workers, Redis GEO tracking, HMAC-SHA256 payment webhooks, SSE live tracking, and grounded Gemini AI customer support.',
  },
  servers: [
    {
      url: 'http://localhost:5000',
      description: 'Local development server',
    },
  ],
  tags: [
    { name: 'Health', description: 'Application and dependency health checks' },
    { name: 'Auth', description: 'JWT authentication and role-based access control' },
    { name: 'Restaurants', description: 'Active restaurant catalog and menu browsing' },
    { name: 'Orders', description: 'Idempotent order creation, lookup, and state transitions' },
    { name: 'Tracking', description: 'Server-Sent Events (SSE) real-time customer tracking' },
    { name: 'Payments', description: 'HMAC-SHA256 signed payment webhook processing' },
    { name: 'Riders', description: 'High-frequency Redis GEO location ingestion and offers' },
    { name: 'Support', description: 'Grounded Gemini AI customer support with tool calling' },
    { name: 'Eval', description: 'Feature-flagged automated evaluation actor provisioning' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        required: ['success', 'message', 'code'],
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string', example: 'Unauthorized' },
          code: { type: 'string', example: 'UNAUTHORIZED' },
          details: {
            nullable: true,
            description: 'Optional structured error details (e.g., validation issues)',
          },
          requestId: { type: 'string', example: 'e54ab976-1a45-4aaf-ba2b-670755b920b1' },
        },
      },
      Order: {
        type: 'object',
        required: ['id', 'status', 'total'],
        properties: {
          id: { type: 'string', example: '676c1234abcd5678ef901234' },
          status: {
            type: 'string',
            enum: ['PLACED', 'ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED'],
            example: 'PLACED',
          },
          total: { type: 'number', example: 499 },
          paymentStatus: {
            type: 'string',
            enum: ['PENDING', 'PAID', 'FAILED', 'REFUNDED'],
            example: 'PENDING',
          },
          customerId: { type: 'string' },
          restaurantId: { type: 'string' },
          riderId: { type: 'string', nullable: true },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                itemId: { type: 'string', example: 'item_1' },
                name: { type: 'string', example: 'Signature Biryani' },
                price: { type: 'number', example: 250 },
                quantity: { type: 'integer', example: 2 },
                subtotal: { type: 'number', example: 500 },
              },
            },
          },
          deliveryLocation: {
            type: 'object',
            properties: {
              lat: { type: 'number', example: 17.493 },
              lng: { type: 'number', example: 78.399 },
              address: { type: 'string', example: 'Hitech City, Hyderabad' },
            },
          },
          createdAt: { type: 'string', format: 'date-time' },
          updatedAt: { type: 'string', format: 'date-time' },
        },
      },
      RiderOffersResponse: {
        type: 'object',
        required: ['offers'],
        properties: {
          offers: {
            type: 'array',
            items: {
              type: 'object',
              required: ['offer_id', 'order_id'],
              properties: {
                offer_id: { type: 'string', example: '676c1234abcd5678ef909999' },
                order_id: { type: 'string', example: '676c1234abcd5678ef901234' },
              },
            },
          },
        },
      },
      EvalActorsResponse: {
        type: 'object',
        required: ['riders', 'restaurants', 'customers'],
        properties: {
          riders: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'token', 'capacity'],
              properties: {
                id: { type: 'string' },
                token: { type: 'string' },
                capacity: { type: 'integer', example: 2 },
              },
            },
          },
          restaurants: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'token'],
              properties: {
                id: { type: 'string' },
                token: { type: 'string' },
              },
            },
          },
          customers: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'token'],
              properties: {
                id: { type: 'string' },
                token: { type: 'string' },
              },
            },
          },
        },
      },
    },
    responses: {
      BadRequest: {
        description: 'Validation or malformed request error',
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
        },
      },
      Unauthorized: {
        description: 'Missing, invalid, or expired authentication / signature',
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
        },
      },
      Forbidden: {
        description: 'Authenticated actor lacks permission for this action or resource',
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
        },
      },
      NotFound: {
        description: 'Requested resource does not exist',
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
        },
      },
      Conflict: {
        description: 'State transition, idempotency, capacity, or concurrency conflict',
        content: {
          'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
        },
      },
    },
  },
  paths: {
    '/api/health': {
      get: {
        tags: ['Health'],
        summary: 'Check application, MongoDB, and Redis health',
        responses: {
          200: { description: 'All services healthy' },
          503: { description: 'One or more dependencies degraded' },
        },
      },
    },
    '/api/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new user (CUSTOMER, RESTAURANT, or RIDER)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password'],
                properties: {
                  name: { type: 'string', example: 'Suraj Sharma' },
                  email: { type: 'string', format: 'email', example: 'suraj@example.com' },
                  password: { type: 'string', minLength: 8, example: 'StrongPass123!' },
                  role: {
                    type: 'string',
                    enum: ['CUSTOMER', 'RESTAURANT', 'RIDER'],
                    default: 'CUSTOMER',
                  },
                },
              },
            },
          },
        },
        responses: {
          201: { description: 'User registered and JWT access token returned' },
          400: { $ref: '#/components/responses/BadRequest' },
          409: { $ref: '#/components/responses/Conflict' },
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate and obtain a JWT access token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email', example: 'suraj@example.com' },
                  password: { type: 'string', example: 'StrongPass123!' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Login succeeded with JWT access token' },
          401: { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Return current authenticated user profile',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Authenticated user profile (no password hash)' },
          401: { $ref: '#/components/responses/Unauthorized' },
        },
      },
    },
    '/api/restaurants': {
      get: {
        tags: ['Restaurants'],
        summary: 'List active restaurants with pagination and search',
        parameters: [
          {
            name: 'page',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, default: 1 },
          },
          {
            name: 'limit',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 12 },
          },
          {
            name: 'search',
            in: 'query',
            required: false,
            schema: { type: 'string', example: 'Biryani' },
          },
        ],
        responses: {
          200: {
            description: 'Paginated active restaurant summaries (public catalog, no ownerId)',
            content: {
              'application/json': {
                example: {
                  restaurants: [
                    {
                      id: '676c1234abcd5678ef900001',
                      name: 'Deccan Spice House',
                      isActive: true,
                      location: { lat: 17.4932, lng: 78.3991 },
                      menuItemCount: 5,
                      availableItemCount: 5,
                    },
                  ],
                  pagination: { page: 1, limit: 12, total: 5, totalPages: 1 },
                },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
        },
      },
    },
    '/api/restaurants/mine': {
      get: {
        tags: ['Restaurants'],
        summary: 'List restaurants owned by the authenticated RESTAURANT user (or all for ADMIN)',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Owned restaurant summaries' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
        },
      },
    },
    '/api/restaurants/{id}/orders': {
      get: {
        tags: ['Restaurants'],
        summary: 'List incoming orders for a restaurant owned by the authenticated user (or ADMIN)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          {
            name: 'page',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, default: 1 },
          },
          {
            name: 'limit',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
          },
          {
            name: 'status',
            in: 'query',
            required: false,
            schema: {
              type: 'string',
              enum: ['PLACED', 'ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED'],
            },
          },
        ],
        responses: {
          200: {
            description:
              'Paginated incoming orders sorted newest-first with status counts and minimal customer context (no email/credentials).',
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/restaurants/{id}/menu': {
      get: {
        tags: ['Restaurants'],
        summary: 'Retrieve menu items for an active restaurant',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          {
            name: 'availableOnly',
            in: 'query',
            required: false,
            schema: { type: 'boolean', default: false },
          },
        ],
        responses: {
          200: {
            description: 'Restaurant info and embedded menu items',
            content: {
              'application/json': {
                example: {
                  restaurant: {
                    id: '676c1234abcd5678ef900001',
                    name: 'Deccan Spice House',
                    isActive: true,
                    location: { lat: 17.4932, lng: 78.3991 },
                  },
                  menu: [
                    {
                      itemId: 'item_biryani_1',
                      name: 'Hyderabadi Chicken Dum Biryani',
                      price: 299,
                      isAvailable: true,
                    },
                  ],
                },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/orders': {
      get: {
        tags: ['Orders'],
        summary: 'List orders scoped strictly by authenticated user role with pagination',
        description:
          'CUSTOMER receives only their own orders, RESTAURANT receives only orders for owned restaurants, RIDER receives only assigned orders, and ADMIN receives all orders. Client-supplied ownership query parameters are ignored.',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'page',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, default: 1 },
          },
          {
            name: 'limit',
            in: 'query',
            required: false,
            schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
          },
          {
            name: 'status',
            in: 'query',
            required: false,
            schema: {
              type: 'string',
              enum: ['PLACED', 'ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED'],
            },
          },
        ],
        responses: {
          200: {
            description: 'Paginated orders sorted newest-first without sensitive fields',
            content: {
              'application/json': {
                example: {
                  orders: [
                    {
                      id: '676c1234abcd5678ef900099',
                      status: 'PLACED',
                      total: 598,
                      paymentStatus: 'PENDING',
                      customerId: '676c1234abcd5678ef900010',
                      restaurantId: '676c1234abcd5678ef900001',
                      riderId: null,
                      items: [
                        {
                          itemId: 'item_biryani_1',
                          name: 'Hyderabadi Chicken Dum Biryani',
                          price: 299,
                          quantity: 2,
                          subtotal: 598,
                        },
                      ],
                      deliveryLocation: { lat: 17.493, lng: 78.399, address: 'Hitech City' },
                      createdAt: '2026-12-26T10:00:00.000Z',
                      updatedAt: '2026-12-26T10:00:00.000Z',
                    },
                  ],
                  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
                },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
        },
      },
      post: {
        tags: ['Orders'],
        summary: 'Create an order idempotently with trusted server-side pricing',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'Idempotency-Key',
            in: 'header',
            required: true,
            schema: { type: 'string', example: 'ord-idem-001' },
            description:
              'Unique key per customer order attempt. Repeated identical requests replay the original response with X-Idempotent-Replay: true; different payloads return 409.',
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['restaurantId', 'items', 'deliveryLocation'],
                properties: {
                  restaurantId: { type: 'string', example: '676c1234abcd5678ef900001' },
                  items: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['itemId', 'quantity'],
                      properties: {
                        itemId: { type: 'string', example: 'item_1' },
                        quantity: { type: 'integer', minimum: 1, example: 2 },
                      },
                    },
                  },
                  deliveryLocation: {
                    type: 'object',
                    required: ['lat', 'lng'],
                    properties: {
                      lat: { type: 'number', example: 17.493 },
                      lng: { type: 'number', example: 78.399 },
                      address: { type: 'string', example: 'Hitech City, Hyderabad' },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          201: {
            description: 'Order created (or replayed idempotently)',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/Order' } },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
          409: { $ref: '#/components/responses/Conflict' },
        },
      },
    },
    '/api/orders/{id}': {
      get: {
        tags: ['Orders'],
        summary: 'Retrieve an order by ID',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: {
            description: 'Order JSON including id, status, and total',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/Order' } },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/orders/{id}/status': {
      post: {
        tags: ['Orders'],
        summary: 'Transition order status through legal lifecycle',
        description:
          'Legal flow: PLACED -> ACCEPTED -> READY -> PICKED_UP -> DELIVERED. ACCEPTED requires paymentStatus=PAID. Transitioning to READY asynchronously enqueues a BullMQ dispatch job.',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['status'],
                properties: {
                  status: {
                    type: 'string',
                    enum: ['ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED'],
                    example: 'ACCEPTED',
                  },
                  reason: { type: 'string', example: 'Kitchen ready' },
                  metadata: { type: 'object' },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Updated order',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/Order' } },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
          409: { $ref: '#/components/responses/Conflict' },
        },
      },
    },
    '/api/orders/{id}/track': {
      get: {
        tags: ['Tracking'],
        summary: 'Subscribe to live order tracking via Server-Sent Events (SSE)',
        description:
          'Streams `order.status`, `rider.assigned`, `rider.location`, and `delivery.eta` events backed by Redis Pub/Sub. Supports `Last-Event-ID` reconnection, `retry: 3000`, and 15-second `: heartbeat` comments. Owning CUSTOMER or ADMIN only.',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          {
            name: 'Last-Event-ID',
            in: 'header',
            required: false,
            schema: { type: 'string' },
          },
        ],
        responses: {
          200: {
            description: 'SSE stream opened (`text/event-stream`)',
            content: {
              'text/event-stream': {
                example:
                  'retry: 3000\n\nid: 1700000000000-a1b2c3d4\nevent: rider.location\ndata: {"lat":17.493,"lng":78.399,"etaMinutes":8,"approximate":true}\n\n',
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/payments/webhook': {
      post: {
        tags: ['Payments'],
        summary: 'Process HMAC-SHA256 signed payment gateway webhook',
        description:
          'Signature formula: `HMAC-SHA256(WEBHOOK_SECRET, "<t>.<raw body>")`. Compared with `crypto.timingSafeEqual`. Timestamp tolerance: 300 seconds. Raw request bytes are preserved before JSON parsing.',
        parameters: [
          {
            name: 'X-Signature',
            in: 'header',
            required: true,
            schema: { type: 'string', example: 't=1700000000,v1=<64-char-hex-hmac-sha256>' },
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['id', 'type', 'data'],
                properties: {
                  id: { type: 'string', example: 'evt_123' },
                  type: {
                    type: 'string',
                    enum: ['payment.succeeded', 'payment.failed'],
                    example: 'payment.succeeded',
                  },
                  data: {
                    type: 'object',
                    required: ['order_id', 'amount'],
                    properties: {
                      order_id: { type: 'string', example: '676c1234abcd5678ef901234' },
                      amount: { type: 'number', example: 499 },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Webhook verified and processed (or idempotent duplicate)' },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          404: { $ref: '#/components/responses/NotFound' },
          409: { $ref: '#/components/responses/Conflict' },
        },
      },
    },
    '/api/payments/sessions': {
      post: {
        tags: ['Payments'],
        summary: 'Initiate a MOCK_GATEWAY demo payment session (feature-flagged)',
        description:
          'Available only when `ENABLE_MOCK_PAYMENT_DEMO=true` (returns 404 otherwise). Derives amount strictly from MongoDB `order.total`. Requires owning `CUSTOMER` JWT.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['orderId'],
                properties: {
                  orderId: { type: 'string', example: '676c1234abcd5678ef901234' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Existing active payment session returned' },
          201: { description: 'New MOCK_GATEWAY payment session created' },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { description: 'Order not found or demo payment checkout disabled' },
          409: { $ref: '#/components/responses/Conflict' },
        },
      },
    },
    '/api/payments/sessions/{sessionId}': {
      get: {
        tags: ['Payments'],
        summary: 'Fetch MOCK_GATEWAY demo payment session status (feature-flagged)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'sessionId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Payment session details' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/payments/sessions/{sessionId}/complete': {
      post: {
        tags: ['Payments'],
        summary:
          'Simulate MOCK_GATEWAY outcome via server-side HMAC-signed webhook (feature-flagged)',
        description:
          'Available only when `ENABLE_MOCK_PAYMENT_DEMO=true`. Builds the webhook event strictly from trusted DB values, signs it server-side with `WEBHOOK_SECRET`, verifies via `verifyWebhookSignature`, and executes `processWebhookEvent`. Never exposes `WEBHOOK_SECRET`.',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'sessionId', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['outcome'],
                properties: {
                  outcome: { type: 'string', enum: ['succeeded', 'failed'], example: 'succeeded' },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Outcome verified and processed via signed webhook (or idempotent replay)',
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
          409: { $ref: '#/components/responses/Conflict' },
        },
      },
    },
    '/api/riders/{id}/location': {
      post: {
        tags: ['Riders'],
        summary: 'Ingest rider GPS location into Redis GEO',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['lat', 'lng'],
                properties: {
                  lat: { type: 'number', minimum: -90, maximum: 90, example: 17.493 },
                  lng: { type: 'number', minimum: -180, maximum: 180, example: 78.399 },
                  heading: { type: 'number', minimum: 0, maximum: 360, example: 120 },
                  speed: { type: 'number', minimum: 0, maximum: 250, example: 25 },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Location updated in Redis GEO and broadcasted to active orders' },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
        },
      },
    },
    '/api/riders/{id}/offers': {
      get: {
        tags: ['Riders'],
        summary: 'List active non-expired dispatch offers for the rider',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: {
            description: 'Pending offers',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/RiderOffersResponse' },
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
        },
      },
    },
    '/api/riders/{id}/offers/{offerId}/accept': {
      post: {
        tags: ['Riders'],
        summary: 'Atomically accept a pending dispatch offer and reserve rider capacity',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'offerId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Offer accepted and order assigned (idempotent on replay)' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
          409: { $ref: '#/components/responses/Conflict' },
        },
      },
    },
    '/api/riders/{id}/offers/{offerId}/reject': {
      post: {
        tags: ['Riders'],
        summary: 'Reject a pending dispatch offer and trigger next rider dispatch',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'offerId', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Offer rejected and next dispatch job enqueued' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
          409: { $ref: '#/components/responses/Conflict' },
        },
      },
    },
    '/api/support/ask': {
      post: {
        tags: ['Support'],
        summary: 'Ask grounded AI customer support about an authorized order',
        description:
          'Uses Gemini (@google/genai) tool calling over 5 controlled backend tools (`getOrderDetails`, `getRiderLocation`, `calculateETA`, `getOrderTimeline`, `classifyDelay`) with deterministic fallback when Gemini is unavailable.',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['question', 'orderId'],
                properties: {
                  question: { type: 'string', example: 'Where is my order?' },
                  orderId: { type: 'string', example: '676c1234abcd5678ef901234' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Grounded answer, toolsUsed, verifiedData, and delayClassification' },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          403: { $ref: '#/components/responses/Forbidden' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/eval/actors': {
      post: {
        tags: ['Eval'],
        summary: 'Bulk-provision evaluation actors (enabled only when ENABLE_EVAL_ENDPOINT=true)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['riders', 'restaurants', 'customers', 'near'],
                properties: {
                  riders: { type: 'integer', example: 10 },
                  restaurants: { type: 'integer', example: 5 },
                  customers: { type: 'integer', example: 10 },
                  near: {
                    type: 'object',
                    required: ['lat', 'lng'],
                    properties: {
                      lat: { type: 'number', example: 17.493 },
                      lng: { type: 'number', example: 78.399 },
                    },
                  },
                  rider_capacity: { type: 'integer', default: 2, example: 2 },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Provisioned actors with IDs, JWTs, and capacities',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/EvalActorsResponse' },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          404: { description: 'Returned when ENABLE_EVAL_ENDPOINT is false' },
        },
      },
    },
  },
};
