// All server settings that you may want to change, in one place.
// (Secrets such as passwords and API keys are NOT here: they live in .env.)
module.exports = {
  PORT: 3000,
  TIME_ZONE: "Europe/Belgrade",   // dates ("earliest order date") and times are shown in this zone

  // Orders. The browser reads MIN_PREPARATION_HOURS from GET /api/order-rules.
  MIN_PREPARATION_HOURS: 48,      // an order needs at least this long to be prepared
  MAX_ORDER_MONTHS: 3,            // the wanted date may be at most this many months ahead
  MAX_ITEM_QUANTITY: 20,          // most pieces of one product in one order
  MAX_ORDER_ITEMS: 20,            // most different products in one order
  MAX_STOCK_QUANTITY: 100000,     // highest stock number the admin may type

  // Online payment switch. false: the buyer cannot pay by card; every order is paid in person / on delivery ("cod"), the server
  // ignores a card request, and the payment page is never used. true: the buyer chooses between card and paying in person.
  ONLINE_PAYMENT: false,

  // Online payment (TEST gateway, see server/routes/payment.js). An order that is not paid within
  // PAYMENT_TIMEOUT_MINUTES is cancelled by itself and its stock is given back. The server looks for such orders every PAYMENT_CHECK_SECONDS.
  PAYMENT_TIMEOUT_MINUTES: 5,
  PAYMENT_CHECK_SECONDS: 30,
  PAYMENT_MAX_ATTEMPTS: 5,        // wrong or declined cards allowed per order; after that the payment is locked until the order expires

  // Pictures of a workshop (the carousel on its card and the lane of pictures on its page): at least MIN, at most MAX.
  WORKSHOP_MIN_PHOTOS: 4,
  WORKSHOP_MAX_PHOTOS: 12,
  PRODUCT_MAX_PHOTOS: 8,   // pictures of one product
  GALLERY_MAX_PHOTOS: 60,   // pictures in one gallery album
  SERVICE_MAX_PHOTOS: 12,   // pictures of one service (it needs at least 1 to be shown on the site)
  UPLOAD_MAX_SIZE: "5mb",   // largest picture the admin may upload (the browser shrinks it first)

  // Longest text accepted from a form (longer text is cut off).
  MAX_LENGTH: { name: 100, email: 200, phone: 30, address: 200, message: 2000, productName: 100, productDimensions: 500, productDescription: 1000, workshopTitle: 100, workshopLocation: 100, workshopDescription: 2000, serviceTitle: 100, serviceSummary: 200, serviceDetails: 3000 },

  // Contact form protection: at most CONTACT_LIMIT messages per visitor (IP address) per CONTACT_WINDOW_MINUTES.
  CONTACT_LIMIT: 5,
  CONTACT_WINDOW_MINUTES: 10,

  // Admin login protection: after ADMIN_LOGIN_MAX_FAILS wrong passwords from one IP address,
  // that address is blocked for ADMIN_LOGIN_BLOCK_MINUTES (restarting the server also clears it).
  ADMIN_LOGIN_MAX_FAILS: 5,
  ADMIN_LOGIN_BLOCK_MINUTES: 15,

  // E-mails.
  STUDIO_NAME: require("../../js/shared/site-config").name,   // the studio's identity is in js/shared/site-config.js
  // E-mail colours: the same as the website (css/base/tokens.css).
  EMAIL_BG_COLOR: "#f6f1e6",       // --color-bg: peach-cream page
  EMAIL_CARD_COLOR: "#F5EADC",     // --color-surface: the details card
  EMAIL_BORDER_COLOR: "#d9c7b2",   // lines between the rows and around the card
  EMAIL_TEXT_COLOR: "#632626",     // --color-text
  EMAIL_LINK_COLOR: "#9d5353",     // --color-accent
  EMAIL_TEXT_SIZE: 16,          // pixels

  // Admin e-mail log: how many days back it shows when the page does not say.
  EMAIL_LOG_DEFAULT_DAYS: 30,
};
