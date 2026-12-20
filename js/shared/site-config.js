// WHO THE SITE IS: the one place for the studio's identity. Read by the browser (global `SITE`, so load this file
// BEFORE layout.js) and by the server (`require`, see server/lib/config.js). For another studio, change only this.
// Colours and fonts are in css/base/tokens.css (the e-mail colours in server/lib/config.js), the logo is images/logo.png.
const SITE = {
  name: "Jasna Creative Studio",    // header title, page titles, e-mails, admin login
  ownerName: "Jasna",              // the first name used on the home page ("Zdravo, ja sam ...")
  address: "Ulica 123, Zrenjanin",
  email: "jasnacreativestudio@email.com",
  instagram: "creative_studio_jasna",   // the profile name, without @
  storagePrefix: "jasna",          // prefix of the browser's localStorage keys (cart, pending payment)
};

if (typeof module !== "undefined") module.exports = SITE;   // the server
