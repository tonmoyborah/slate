import Foundation
// Prints the cards Slate would show, as JSON.
print(String(decoding: try! JSONSerialization.data(withJSONObject: Engine().snapshot(), options: [.sortedKeys]), as: UTF8.self))
