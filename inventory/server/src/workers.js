/** Workers' logins. Only the owner gets here (routes/console.js). */
const { Store, Worker } = require("./models");
const { hashPassword } = require("./lib/auth");
const { AppError, badRequest, notFound } = require("./lib/errors");

const list = () => Worker.find({}, { name: 1, login: 1, storeId: 1 }).sort({ name: 1 }).lean();

async function checkStore(storeId) {
  if (typeof storeId !== "string" || !(await Store.exists({ _id: storeId }))) throw badRequest("Choose a store.");
}
function checkPassword(password) {
  if (typeof password !== "string" || password.length < 8 || password.length > 100) throw badRequest("The password needs at least 8 characters.");
}

async function add({ name, login, password, storeId }) {
  await checkStore(storeId);
  checkPassword(password);
  if (!/^[a-z0-9._-]{3,30}$/i.test(String(login ?? "").trim())) throw badRequest("The login needs 3 to 30 letters or numbers, without spaces.");
  try {
    const { _id } = await Worker.create({ name, login, storeId, passwordHash: await hashPassword(password) });
    return { _id };
  } catch (err) {
    if (err.code === 11000) throw new AppError("CONFLICT", "Someone already has this login. Choose another.", 409);
    throw err;
  }
}

/** Another store, a new password, or both. A new password signs them out everywhere. */
async function change(id, { storeId, password }) {
  const update = {};
  if (storeId !== undefined) {
    await checkStore(storeId);
    update.$set = { storeId };
  }
  if (password !== undefined) {
    checkPassword(password);
    update.$set = { ...update.$set, passwordHash: await hashPassword(password) };
    update.$inc = { passwordVersion: 1 };
  }
  if (!(await Worker.findByIdAndUpdate(id, update))) throw notFound("This worker was already removed.");
  return { _id: id };
}

async function remove(id) {
  await Worker.deleteOne({ _id: id });
  return { _id: id };
}

module.exports = { list, add, change, remove };
