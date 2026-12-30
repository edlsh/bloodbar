// What the panel shows, from the answer of `bloodbar window figures`. Without Qt, so that Node can test it.

// The answer, or null when it is not one that this panel understands.
function read(text, code) {
    if (code !== 0) return null;
    try {
        var data = JSON.parse(text);
        return data && data.version === 1 && Array.isArray(data.providers) ? data : null;
    } catch (error) {
        return null;
    }
}

function percent(quota) { return Math.max(0, Math.min(100, Number(quota.percent) || 0)); }

// The first providers with one figure each. 0 shows all of them.
function segments(data, most) {
    if (!data) return [];
    var limit = Number(most);
    if (!(limit >= 0)) limit = 2;
    return (limit > 0 ? data.providers.slice(0, limit) : data.providers).map(function(row) {
        var first = row.quotas[0];
        return {name: row.name, icon: row.icon || "", text: first ? first.figure.replace(/ (left|used)$/, "") : row.summary,
            warn: row.quotas.some(function(quota) { return quota.warn; })};
    });
}

function hidden(data, most) { return data ? data.providers.length - segments(data, most).length : 0; }

// The bar without icons, and the words for the pointer.
function label(data, most) {
    if (!data) return "BloodBar —";
    var shown = segments(data, most).map(function(one) { return one.name + " " + one.text; });
    if (!shown.length) return "BloodBar";
    var more = hidden(data, most);
    return (data.failed ? "! " : "") + shown.join(" · ") + (more > 0 ? " +" + more : "");
}

function state(data) {
    if (!data) return "BloodBar is not running.";
    if (data.busy) return "Refreshing…";
    if (data.failed) return "The last check failed. These figures are older.";
    return data.providers.length ? "" : "Turn on a provider in Settings.";
}

function line(quota) {
    return quota.figure + (quota.reset === "due" ? " · reset due" : quota.reset ? " · resets in " + quota.reset : "");
}

if (typeof module !== "undefined") module.exports = {read, percent, segments, hidden, label, state, line};
