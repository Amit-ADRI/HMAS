// Escape user text before using it inside a MongoDB $regex (otherwise '(' or '[' -> 500).
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

module.exports = { escapeRegex };
