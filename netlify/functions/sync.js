const { MongoClient } = require("mongodb");
const crypto = require("crypto");

let cachedClient;
let cachedDb;

function json(statusCode, body) {
  return {
    statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    },
    body: JSON.stringify(body)
  };
}

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

async function getCollection() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured.");
  if (!cachedClient) {
    cachedClient = new MongoClient(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 10000
    });
    await cachedClient.connect();
    cachedDb = cachedClient.db(process.env.MONGODB_DB || "ncert_samajh");
  }
  return cachedDb.collection("chapters");
}

exports.handler = async (event) => {
  if (!["GET", "POST"].includes(event.httpMethod)) {
    return json(405, { error: "Method not allowed." });
  }

  const expected = process.env.SYNC_SECRET;
  const suppliedSecret = Object.entries(event.headers || {})
    .find(([name]) => name.toLowerCase() === "x-sync-secret")?.[1];
  if (!expected || !safeEqual(suppliedSecret, expected)) {
    return json(401, { error: "Wrong sync passcode or sync is not configured." });
  }

  try {
    const collection = await getCollection();

    if (event.httpMethod === "GET") {
      const docs = await collection.find({}, {
        projection: { _id: 1, id: 1, u: 1, data: 1 },
        maxTimeMS: 10000
      }).limit(500).toArray();

      return json(200, {
        chapters: docs.map((doc) => ({
          id: Number(doc.id ?? doc._id),
          u: Number(doc.u || 0),
          data: doc.data
        })).filter((doc) => Number.isSafeInteger(doc.id) && doc.data && typeof doc.data === "object")
      });
    }

    let payload;
    try {
      payload = JSON.parse(event.body || "{}");
    } catch {
      return json(400, { error: "Request body must be valid JSON." });
    }

    const chapters = Array.isArray(payload.chapters) ? payload.chapters : [];
    const deleted = Array.isArray(payload.del) ? payload.del : [];

    if (chapters.length > 100 || deleted.length > 500) {
      return json(413, { error: "Too many chapters in one sync request." });
    }

    const operations = [];
    for (const chapter of chapters) {
      const id = Number(chapter?.id);
      const updated = Number(chapter?.u);
      const data = chapter?.data;

      if (!Number.isSafeInteger(id) || id <= 0 ||
          !Number.isFinite(updated) ||
          !data || typeof data !== "object" || Array.isArray(data)) {
        return json(400, { error: "A chapter has an invalid id, timestamp, or data object." });
      }

      const serialized = JSON.stringify(data);
      if (serialized.length > 750000) {
        return json(413, { error: "A chapter is too large to sync." });
      }

      operations.push({
        replaceOne: {
          filter: { _id: String(id) },
          replacement: { _id: String(id), id, u: updated, data },
          upsert: true
        }
      });
    }

    if (operations.length) {
      await collection.bulkWrite(operations, { ordered: false });
    }

    const ids = deleted.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0);
    if (ids.length) {
      await collection.deleteMany({ _id: { $in: ids.map(String) } });
    }

    return json(200, { ok: true, saved: operations.length, deleted: ids.length });
  } catch (error) {
    console.error("sync function error:", error);
    return json(500, { error: "Database sync failed. Check Netlify function logs and MongoDB settings." });
  }
};
