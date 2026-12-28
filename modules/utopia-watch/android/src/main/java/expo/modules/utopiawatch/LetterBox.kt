package expo.modules.utopiawatch

import java.io.File

/** Letters that came while no JS ran, one line each, in order, until JS says it has the first `n`. */
class LetterBox(private val file: File) {
  fun held(): List<String> = file.takeIf { it.exists() }?.readLines().orEmpty().filter { it.isNotBlank() }
  fun add(json: String) = file.appendText(json.replace("\n", " ") + "\n")
  /** One that came after JS read the box stays. */
  fun forget(n: Int) {
    val rest = held().drop(n)
    if (rest.isEmpty()) { file.delete(); return }
    val tmp = File(file.path + ".tmp") // written aside and renamed: ended in between, no letter is lost
    tmp.writeText(rest.joinToString("\n", postfix = "\n"))
    if (!tmp.renameTo(file)) throw java.io.IOException("watch-inbox.jsonl was not replaced")
  }
}
