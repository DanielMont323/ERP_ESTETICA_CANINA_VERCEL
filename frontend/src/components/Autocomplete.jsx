import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';

const Autocomplete = ({
  placeholder = 'Buscar...',
  fetchOptions,
  localOptions = [], // Local options array
  displayValue = (item) => item.name || item.toString(),
  getOptionValue = (item) => item._id || item,
  value,
  onChange,
  required = false,
  disabled = false,
  className = '',
  filterParams = {},
  minLength = 2,
  debounceMs = 300,
  allowDeleteClear = false, // Allow Delete key to clear search text when no selection is confirmed
  // Para lector de código de barras: Enter busca de inmediato y elige si hay un solo resultado
  scanner = false,
  getOptionCode, // código de la opción; si coincide completo con lo escaneado se elige sola
  onNotFound // (texto, error) cuando Enter no encuentra nada
}) => {
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [dropdownStyle, setDropdownStyle] = useState({});
  const [mounted, setMounted] = useState(false);
  const inputRef = useRef(null);
  const dropdownRef = useRef(null);
  const temporizador = useRef(null);
  const turno = useRef(0); // solo cuenta la última búsqueda; las respuestas atrasadas se ignoran
  const elegido = useRef(null); // texto que dejó en el campo la última selección

  useEffect(() => () => { clearTimeout(temporizador.current); turno.current++; }, []);

  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, []);

  // Cancela la búsqueda pendiente y descarta la que esté en camino
  const cancelarBusqueda = () => {
    clearTimeout(temporizador.current);
    turno.current++;
    setLoading(false);
  };

  // Fetch options with debounce. El temporizador vive en un ref: antes se recreaba en cada
  // render y cada tecla lanzaba su propia consulta sin esperar.
  const fetchOptionsDebounced = (searchQuery) => {
    clearTimeout(temporizador.current);
    const miTurno = ++turno.current;
    temporizador.current = setTimeout(async () => {
      if (minLength > 0 && searchQuery.length < minLength) {
        setOptions([]);
        setIsOpen(false);
        return;
      }

      setLoading(true);
      try {
        // Use local options if provided, otherwise fetch from API
        if (localOptions.length > 0) {
          const filtered = localOptions.filter(option => {
            const display = displayValue(option).toLowerCase();
            return display.includes(searchQuery.toLowerCase());
          });
          setOptions(filtered);
          setIsOpen(filtered.length > 0);
        } else if (fetchOptions) {
          const results = await fetchOptions(searchQuery, filterParams);
          if (miTurno !== turno.current) return;
          const unico = results.length === 1 ? results[0] : null;
          if (scanner && unico && getOptionCode && /^\d{8,}$/.test(searchQuery.trim()) && getOptionCode(unico) === searchQuery.trim()) {
            handleSelectOption(unico);
            return;
          }
          setOptions(results);
          setIsOpen(results.length > 0);
        }
        setSelectedIndex(-1);
      } catch (error) {
        if (miTurno !== turno.current) return;
        console.error('Error fetching options:', error);
        setOptions([]);
        setIsOpen(false);
      } finally {
        if (miTurno === turno.current) setLoading(false);
      }
    }, debounceMs);
  };

  // Enter (o el Enter que manda la pistola): busca sin esperar
  const buscarAhora = async (texto) => {
    clearTimeout(temporizador.current);
    const miTurno = ++turno.current;
    setLoading(true);
    try {
      const results = await fetchOptions(texto, filterParams);
      if (miTurno !== turno.current) return;
      if (results.length === 1) {
        handleSelectOption(results[0]);
        return;
      }
      setOptions(results);
      setIsOpen(results.length > 0);
      setSelectedIndex(results.length > 0 ? 0 : -1);
      if (results.length === 0) {
        if (value) onChange(''); // no dejar elegido el producto anterior
        inputRef.current?.select();
        onNotFound?.(texto, null);
      }
    } catch (error) {
      if (miTurno !== turno.current) return;
      if (value) onChange('');
      onNotFound?.(texto, error);
    } finally {
      if (miTurno === turno.current) setLoading(false);
    }
  };

  // Update query when value changes externally
  useEffect(() => {
    if (value) {
      setQuery(displayValue(value));
    } else {
      setQuery('');
    }
  }, [value, displayValue]);

  // Con el texto seleccionado, el siguiente escaneo lo reemplaza en vez de pegarse al final
  useEffect(() => {
    if (scanner && value && query === displayValue(value) && document.activeElement === inputRef.current) inputRef.current.select();
  }, [scanner, value, query]); // eslint-disable-line react-hooks/exhaustive-deps

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target) &&
          inputRef.current && !inputRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Handle input change
  const handleInputChange = (e) => {
    const newValue = e.target.value;
    setQuery(newValue);
    setSelectedIndex(-1); // lo resaltado era de la búsqueda anterior
    elegido.current = null;
    
    if (minLength === 0 || newValue.length >= minLength) {
      fetchOptionsDebounced(newValue);
    } else {
      cancelarBusqueda();
      setOptions([]);
      setIsOpen(false);
    }
  };

  // Handle focus - load options if minLength is 0
  const handleFocus = () => {
    if (scanner) inputRef.current?.select();
    if (minLength === 0) {
      fetchOptionsDebounced('');
    }
  };

  // Calculate dropdown position when opening
  useEffect(() => {
    if (isOpen && inputRef.current) {
      const rect = inputRef.current.getBoundingClientRect();
      setDropdownStyle({
        position: 'fixed',
        top: `${rect.bottom + window.scrollY}px`,
        left: `${rect.left + window.scrollX}px`,
        width: `${rect.width}px`,
        zIndex: 999999
      });
    }
  }, [isOpen]);

  // Handle option selection
  const handleSelectOption = (option) => {
    cancelarBusqueda();
    elegido.current = displayValue(option);
    const optionValue = getOptionValue(option);
    onChange(optionValue);
    setQuery(displayValue(option));
    setIsOpen(false);
    setSelectedIndex(-1);
  };

  // Handle clear
  const handleClear = () => {
    cancelarBusqueda();
    elegido.current = null;
    setQuery('');
    onChange('');
    setOptions([]);
    setIsOpen(false);
    setSelectedIndex(-1);
    inputRef.current?.focus();
  };

  // Keyboard navigation
  const handleKeyDown = (e) => {
    if (scanner && e.key === 'Enter' && !(isOpen && selectedIndex >= 0)) {
      e.preventDefault();
      const texto = e.target.value.trim();
      if (texto && texto !== elegido.current) buscarAhora(texto);
      return;
    }
    if (!isOpen) {
      if (e.key === 'ArrowDown' && query.length >= minLength) {
        e.preventDefault();
        fetchOptionsDebounced(query);
      }
      // Delete key to clear search text when dropdown is closed and no selection is confirmed
      if (allowDeleteClear && e.key === 'Delete' && query.length > 0 && !value) {
        e.preventDefault();
        setQuery('');
        onChange('');
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedIndex((prev) => 
          prev < options.length - 1 ? prev + 1 : prev
        );
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSelectedIndex((prev) => 
          prev > 0 ? prev - 1 : -1
        );
        break;
      case 'Enter':
        e.preventDefault();
        if (selectedIndex >= 0 && options[selectedIndex]) {
          handleSelectOption(options[selectedIndex]);
        }
        break;
      case 'Escape':
        e.preventDefault();
        setIsOpen(false);
        setSelectedIndex(-1);
        break;
      case 'Tab':
        if (selectedIndex >= 0 && options[selectedIndex]) {
          e.preventDefault();
          handleSelectOption(options[selectedIndex]);
        } else {
          setIsOpen(false);
        }
        break;
      default:
        break;
    }
  };

  // Scroll selected option into view
  useEffect(() => {
    if (selectedIndex >= 0 && dropdownRef.current) {
      const selectedElement = dropdownRef.current.children[selectedIndex];
      if (selectedElement) {
        selectedElement.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  return (
    <div className="relative" style={{ position: 'relative', zIndex: 50 }}>
      <div className="relative">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={handleInputChange}
          onKeyDown={handleKeyDown}
          onFocus={handleFocus}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          className={`form-input pr-10 ${className}`}
        />
        {query && !disabled && (
          <button
            type="button"
            onClick={handleClear}
            className="absolute right-8 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600 focus:outline-none"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        <div className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 pointer-events-none">
          {loading ? (
            <div className="animate-spin h-4 w-4 border-2 border-gray-400 border-t-transparent rounded-full" />
          ) : (
            <Search className="h-4 w-4" />
          )}
        </div>
      </div>

      {mounted && isOpen && options.length > 0 && createPortal(
        <div
          ref={dropdownRef}
          className="bg-white dark:bg-dark-card border border-gray-300 dark:border-dark-border rounded-md shadow-lg max-h-60 overflow-auto"
          style={dropdownStyle}
        >
          {options.map((option, index) => (
            <div
              key={getOptionValue(option)}
              onClick={() => handleSelectOption(option)}
              className={`px-4 py-2 cursor-pointer transition-colors ${
                index === selectedIndex
                  ? 'bg-blue-100 dark:bg-blue-900 text-blue-900 dark:text-blue-100'
                  : 'hover:bg-gray-100 dark:hover:bg-dark-surface text-gray-900 dark:text-gray-200'
              }`}
            >
              {displayValue(option)}
            </div>
          ))}
        </div>,
        document.body
      )}

      {isOpen && query.length >= minLength && options.length === 0 && !loading && (
        <div className="absolute z-50 w-full mt-1 bg-white dark:bg-dark-card border border-gray-300 dark:border-dark-border rounded-md shadow-lg px-4 py-2 text-gray-500 dark:text-dark-textSecondary">
          No se encontraron resultados
        </div>
      )}
    </div>
  );
};

export default Autocomplete;
