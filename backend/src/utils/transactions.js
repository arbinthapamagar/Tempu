import mongoose from 'mongoose';

// Multi-document transactions need a replica set (Atlas always is one). A
// plain standalone mongod — the default local docker setup — rejects them, so
// detect support once and let callers fall back to sequential writes there.
let cached = null;

export async function supportsTransactions() {
    if (cached !== null) return cached;
    try {
        const hello = await mongoose.connection.db.admin().command({ hello: 1 });
        cached = Boolean(hello.setName) || hello.msg === 'isdbgrid';
    } catch {
        cached = false;
    }
    if (!cached) console.warn('[db] MongoDB is standalone: transactions disabled, writes run sequentially');
    return cached;
}
